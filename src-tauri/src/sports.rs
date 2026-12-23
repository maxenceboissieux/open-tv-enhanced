//! Football fixtures of the coming hours, each tied to the channel that airs it.
//! The calendar comes from SportScore (no key; its terms ask for a visible link back, shown
//! by the frontend). It says nothing about broadcasters, so the channel is found by reading
//! the provider's guide of the usual sport stations for a programme naming the teams around
//! kick-off, then by looking for an event channel named after the match.

use crate::{
    country, log::log, media_type, source_type, sql,
    types::{Channel, Source},
    utils::http_client_builder,
    xtream::{self, Listing},
};
use anyhow::{Result, bail};
use chrono::{DateTime, Duration as ChronoDuration, Local, NaiveDate, NaiveDateTime, TimeZone, Utc};
use futures::{StreamExt, stream};
use regex::Regex;
use reqwest::{StatusCode, header::RETRY_AFTER};
use rusqlite::params_from_iter;
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    sync::{
        LazyLock, Mutex,
        atomic::{AtomicBool, Ordering},
    },
    time::{Duration, Instant},
};

const UNREACHABLE: &str = "Calendrier sportif injoignable";
const API: &str = "https://sportscore.com/api/v1/fixtures/";
/// A competition's day is asked again often while one of its matches runs, seldom otherwise
const LIVE_TTL: Duration = Duration::from_secs(2 * 60);
const FIXTURES_TTL: Duration = Duration::from_secs(30 * 60);
/// Days beyond the coming hours move little
const NEXT_TTL: Duration = Duration::from_secs(6 * 3600);
const GUIDE_TTL: Duration = Duration::from_secs(30 * 60);
/// A station the provider has no guide for is not asked again for a while
const NO_GUIDE_TTL: Duration = Duration::from_secs(6 * 3600);
const PARALLEL: usize = 4;
/// The calendar refuses requests past some sixty in a burst: they leave spaced out, and a
/// refused one is sent again after a pause
const SPACING: Duration = Duration::from_millis(60);
const CALENDAR_ATTEMPTS: u32 = 4;
const REFUSED_PAUSE: Duration = Duration::from_secs(2);
const MAX_PAUSE: Duration = Duration::from_secs(10);
/// Days looked through for the next matches when none is close
const NEXT_DAYS: usize = 14;
/// Providers drop requests sent too many at a time
const PROVIDER_PARALLEL: usize = 2;
const THROTTLE_PAUSE: Duration = Duration::from_secs(2);
/// Variants of a station asked for a guide before giving up on it
const GUIDE_ATTEMPTS: usize = 3;
const MAX_STATIONS: usize = 80;
const MAX_EVENTS: usize = 40;
/// A match is taken as running for this long after kick-off when the calendar lags behind
const MATCH_SECONDS: i64 = 135 * 60;
const PAST_SECONDS: i64 = 150 * 60;
const AHEAD_SECONDS: i64 = 48 * 3600;

struct Competition {
    slug: &'static str,
    label: &'static str,
    /// Listed even when no channel airs it
    always: bool,
}

const fn competition(slug: &'static str, label: &'static str, always: bool) -> Competition {
    Competition { slug, label, always }
}

const COMPETITIONS: &[Competition] = &[
    competition("french-ligue-1", "Ligue 1", true),
    competition("uefa-champions-league", "Ligue des champions", true),
    competition("uefa-europa-league", "Ligue Europa", true),
    competition("uefa-europa-conference-league", "Ligue Conférence", true),
    competition("fifa-world-cup", "Coupe du monde", true),
    competition("uefa-european-championship", "Euro", true),
    competition("uefa-nations-league", "Ligue des nations", false),
    competition("uefa-european-championship-qualification", "Qualifications Euro", false),
    competition("international-friendly", "Match amical", false),
    competition("caf-africa-cup-of-nations", "Coupe d'Afrique des nations", false),
    competition("coupe-de-france", "Coupe de France", false),
    competition("english-premier-league", "Premier League", false),
    competition("spanish-la-liga", "Liga", false),
    competition("italian-serie-a", "Serie A", false),
    competition("bundesliga", "Bundesliga", false),
];

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct SportEvent {
    pub id: String,
    pub home: String,
    pub away: String,
    pub home_logo: Option<String>,
    pub away_logo: Option<String>,
    pub home_score: Option<i64>,
    pub away_score: Option<i64>,
    pub competition: String,
    /// Kick-off, unix seconds
    pub start: i64,
    pub live: bool,
    /// Minute or period while the match runs, as the calendar words it
    pub status_text: Option<String>,
    pub channel: Option<Channel>,
}

#[derive(Clone, Debug, Default, Serialize)]
pub struct SportsBoard {
    pub events: Vec<SportEvent>,
    /// Guides are still being read: channels may be missing, ask again shortly
    pub pending: bool,
    /// Nothing in the coming hours: these are the next matches, days away
    pub upcoming: bool,
}

#[derive(Clone, Debug)]
struct Fixture {
    id: String,
    home: String,
    away: String,
    home_logo: Option<String>,
    away_logo: Option<String>,
    home_score: Option<i64>,
    away_score: Option<i64>,
    competition: usize,
    start: i64,
    status: String,
    status_text: Option<String>,
}

#[derive(Deserialize)]
struct ApiDay {
    #[serde(default)]
    matches: Vec<ApiMatch>,
}

#[derive(Deserialize)]
struct ApiMatch {
    home: Option<String>,
    away: Option<String>,
    home_logo: Option<String>,
    away_logo: Option<String>,
    #[serde(default)]
    home_score: serde_json::Value,
    #[serde(default)]
    away_score: serde_json::Value,
    status: Option<String>,
    status_text: Option<String>,
    time: Option<String>,
    url: Option<String>,
}

// ---------------------------------------------------------------- text

/// Lowercase ASCII words separated by single spaces: accents folded, the small capitals
/// providers write qualities with (`ᴴᴰ`) read as letters, anything else a separator
fn fold(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        let mapped: &str = match c {
            'à' | 'á' | 'â' | 'ä' | 'ã' | 'å' | 'ă' | 'ą' | 'À' | 'Á' | 'Â' | 'Ä' | 'Å' => "a",
            'ç' | 'ć' | 'č' | 'Ç' | 'Č' => "c",
            'é' | 'è' | 'ê' | 'ë' | 'ě' | 'ę' | 'É' | 'È' | 'Ê' | 'Ë' => "e",
            'í' | 'ì' | 'î' | 'ï' | 'ı' | 'Î' | 'Í' | 'İ' => "i",
            'ñ' | 'ń' | 'ň' => "n",
            'ó' | 'ò' | 'ô' | 'ö' | 'õ' | 'ø' | 'ő' | 'Ô' | 'Ö' | 'Ó' | 'Ø' => "o",
            'ú' | 'ù' | 'û' | 'ü' | 'ű' | 'ů' | 'Ü' | 'Ú' => "u",
            'ý' | 'ÿ' => "y",
            'ş' | 'š' | 'ś' | 'ș' | 'Ş' | 'Š' | 'Ś' => "s",
            'ž' | 'ź' | 'ż' | 'Ž' => "z",
            'ğ' => "g",
            'ł' | 'Ł' => "l",
            'ř' => "r",
            'ț' | 'ť' => "t",
            'đ' | 'ď' => "d",
            'ß' => "ss",
            'æ' | 'Æ' => "ae",
            'œ' | 'Œ' => "oe",
            'ᴴ' | 'ʜ' => "\u{1}h",
            'ᴰ' | 'ᴅ' => "\u{1}d",
            'ᵁ' => "\u{1}u",
            'ˢ' => "\u{1}s",
            'ᶠ' => "\u{1}f",
            _ => "",
        };
        if let Some(letters) = mapped.strip_prefix('\u{1}') {
            // `15ᵁᴴᴰ`: the quality is its own word
            if out.chars().last().is_some_and(|p| p.is_ascii_digit()) {
                out.push(' ');
            }
            out.push_str(letters);
        } else if !mapped.is_empty() {
            out.push_str(mapped);
        } else if c.is_ascii_alphanumeric() {
            out.push(c.to_ascii_lowercase());
        } else {
            out.push(' ');
        }
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Whether `needle` appears in `hay` as whole words (both folded)
fn has_words(hay: &str, needle: &str) -> bool {
    !needle.is_empty() && format!(" {hay} ").contains(&format!(" {needle} "))
}

// ---------------------------------------------------------------- teams

/// Calendar name (folded), name shown and written by French guides, other spellings (folded).
/// A team listed here is matched on these spellings only, which keeps Paris FC apart from
/// Paris SG; the others fall back on comparing their distinctive words.
const TEAMS: &[(&str, &str, &[&str])] = &[
    // Clubs
    ("paris saint germain", "Paris SG", &["psg", "paris saint germain"]),
    ("paris fc", "Paris FC", &[]),
    ("marseille", "Marseille", &["om", "olympique de marseille"]),
    ("lyon", "Lyon", &["ol", "olympique lyonnais"]),
    ("as monaco", "Monaco", &["as monaco"]),
    ("losc lille", "Lille", &["losc"]),
    ("ogc nice", "Nice", &["ogc nice"]),
    ("rc lens", "Lens", &["rc lens"]),
    ("stade rennais fc", "Rennes", &["stade rennais"]),
    ("stade brestois 29", "Brest", &["stade brestois"]),
    ("havre athletic club", "Le Havre", &["havre", "hac"]),
    ("rc strasbourg alsace", "Strasbourg", &["rc strasbourg"]),
    ("angers sco", "Angers", &["sco angers"]),
    ("aj auxerre", "Auxerre", &["aj auxerre"]),
    ("toulouse fc", "Toulouse", &["tfc", "toulouse fc"]),
    ("stade de reims", "Reims", &["stade de reims"]),
    ("inter milan", "Inter Milan", &["inter"]),
    ("ac milan", "AC Milan", &["milan ac", "milan"]),
    ("fc bayern munich", "Bayern Munich", &["bayern"]),
    ("bayer 04 leverkusen", "Bayer Leverkusen", &["leverkusen"]),
    ("borussia dortmund", "Borussia Dortmund", &["dortmund"]),
    ("atletico madrid", "Atlético Madrid", &["atletico", "atletico de madrid"]),
    ("fc barcelona", "FC Barcelone", &["barcelone", "barcelona", "barca"]),
    ("sevilla fc", "FC Séville", &["seville", "sevilla"]),
    ("villarreal cf", "Villarreal", &[]),
    ("rc celta", "Celta Vigo", &["celta"]),
    ("napoli", "Naples", &["napoli"]),
    ("as roma", "AS Rome", &["rome", "roma", "as roma"]),
    ("sporting cp", "Sporting Portugal", &["sporting", "sporting cp", "sporting lisbonne"]),
    ("fc porto", "FC Porto", &["porto"]),
    ("club brugge", "FC Bruges", &["bruges", "club bruges"]),
    ("olympiacos piraeus", "Olympiakos", &["olympiacos", "olympiakos le piree"]),
    ("crvena zvezda", "Étoile rouge de Belgrade", &["etoile rouge", "crvena zvezda"]),
    ("fc copenhagen", "FC Copenhague", &["copenhague", "copenhagen"]),
    ("red bull salzburg", "Salzbourg", &["rb salzbourg", "red bull salzbourg", "salzburg"]),
    ("sk slavia praha", "Slavia Prague", &["slavia praha"]),
    ("ac sparta praha", "Sparta Prague", &["sparta praha"]),
    ("psv eindhoven", "PSV Eindhoven", &["psv"]),
    ("afc ajax", "Ajax Amsterdam", &["ajax"]),
    ("fc shakhtar donetsk", "Chakhtar Donetsk", &["shakhtar donetsk", "shakhtar"]),
    ("union saint gilloise", "Union Saint-Gilloise", &["union sg"]),
    ("tottenham hotspur", "Tottenham", &["tottenham hotspur"]),
    // National teams whose French name differs
    ("germany", "Allemagne", &[]),
    ("england", "Angleterre", &[]),
    ("spain", "Espagne", &[]),
    ("italy", "Italie", &[]),
    ("netherlands", "Pays-Bas", &[]),
    ("belgium", "Belgique", &[]),
    ("croatia", "Croatie", &[]),
    ("switzerland", "Suisse", &[]),
    ("austria", "Autriche", &[]),
    ("denmark", "Danemark", &[]),
    ("sweden", "Suède", &[]),
    ("norway", "Norvège", &[]),
    ("finland", "Finlande", &[]),
    ("iceland", "Islande", &[]),
    ("ireland", "Irlande", &["republique d irlande"]),
    ("northern ireland", "Irlande du Nord", &[]),
    ("scotland", "Écosse", &[]),
    ("wales", "Pays de Galles", &[]),
    ("poland", "Pologne", &[]),
    ("czechia", "République tchèque", &["tchequie"]),
    ("slovakia", "Slovaquie", &[]),
    ("slovenia", "Slovénie", &[]),
    ("hungary", "Hongrie", &[]),
    ("romania", "Roumanie", &[]),
    ("bulgaria", "Bulgarie", &[]),
    ("greece", "Grèce", &[]),
    ("turkiye", "Turquie", &["turkey"]),
    ("serbia", "Serbie", &[]),
    ("bosnia and herzegovina", "Bosnie-Herzégovine", &["bosnie"]),
    ("north macedonia", "Macédoine du Nord", &[]),
    ("albania", "Albanie", &[]),
    ("georgia", "Géorgie", &[]),
    ("armenia", "Arménie", &[]),
    ("azerbaijan", "Azerbaïdjan", &[]),
    ("cyprus", "Chypre", &[]),
    ("malta", "Malte", &[]),
    ("latvia", "Lettonie", &[]),
    ("lithuania", "Lituanie", &[]),
    ("estonia", "Estonie", &[]),
    ("belarus", "Biélorussie", &[]),
    ("russia", "Russie", &[]),
    ("moldova", "Moldavie", &[]),
    ("andorra", "Andorre", &[]),
    ("san marino", "Saint-Marin", &[]),
    ("faroe islands", "Îles Féroé", &["feroe"]),
    ("israel", "Israël", &[]),
    ("brazil", "Brésil", &[]),
    ("argentina", "Argentine", &[]),
    ("colombia", "Colombie", &[]),
    ("chile", "Chili", &[]),
    ("peru", "Pérou", &[]),
    ("ecuador", "Équateur", &[]),
    ("bolivia", "Bolivie", &[]),
    ("mexico", "Mexique", &[]),
    ("usa", "États-Unis", &["usa"]),
    ("japan", "Japon", &[]),
    ("south korea", "Corée du Sud", &[]),
    ("china", "Chine", &[]),
    ("australia", "Australie", &[]),
    ("new zealand", "Nouvelle-Zélande", &[]),
    ("saudi arabia", "Arabie saoudite", &[]),
    ("ir iran", "Iran", &[]),
    ("morocco", "Maroc", &[]),
    ("algeria", "Algérie", &[]),
    ("tunisia", "Tunisie", &[]),
    ("egypt", "Égypte", &[]),
    ("libya", "Libye", &[]),
    ("mauritania", "Mauritanie", &[]),
    ("cameroon", "Cameroun", &[]),
    ("ghana", "Ghana", &[]),
    ("guinea", "Guinée", &[]),
    ("guinea bissau", "Guinée-Bissau", &[]),
    ("equatorial guinea", "Guinée équatoriale", &[]),
    ("gambia", "Gambie", &[]),
    ("south africa", "Afrique du Sud", &[]),
    ("cabo verde", "Cap-Vert", &[]),
    ("senegal", "Sénégal", &[]),
    ("cote d ivoire", "Côte d'Ivoire", &[]),
    ("comoros", "Comores", &[]),
    ("ethiopia", "Éthiopie", &[]),
    ("tanzania", "Tanzanie", &[]),
    ("zambia", "Zambie", &[]),
    ("uganda", "Ouganda", &[]),
    ("somalia", "Somalie", &[]),
    ("sudan", "Soudan", &[]),
    ("south sudan", "Soudan du Sud", &[]),
    ("namibia", "Namibie", &[]),
    ("eritrea", "Érythrée", &[]),
    ("central african republic", "Centrafrique", &["republique centrafricaine"]),
    ("democratic republic of the congo", "RD Congo", &["rdc", "republique democratique du congo"]),
    ("republic of the congo", "Congo", &["congo brazzaville"]),
];

/// Words that tell nothing about which club it is
const FILLER: &[&str] = &[
    "fc", "cf", "ac", "as", "sc", "rc", "aj", "afc", "fk", "sk", "club", "de", "du", "la", "le",
    "the", "sv", "vfb", "tsg", "us", "04", "29",
];

static YOUTH_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)\bU-?\d{2}\b|\bwomen\b|\(w\)|\breserves?\b").unwrap());

struct Team {
    display: String,
    /// Folded spellings; the first one is how French guides write it
    aliases: Vec<String>,
    /// Matched on its spellings only
    strict: bool,
}

fn distinctive(folded: &str) -> Vec<&str> {
    folded
        .split(' ')
        .filter(|w| !w.is_empty() && !FILLER.contains(w))
        .collect()
}

fn team(name: &str) -> Team {
    let folded = fold(name);
    if let Some((_, display, extra)) = TEAMS.iter().find(|(key, _, _)| *key == folded) {
        let mut aliases = vec![fold(display), folded];
        aliases.extend(extra.iter().map(|a| a.to_string()));
        aliases.dedup();
        return Team {
            display: display.to_string(),
            aliases,
            strict: true,
        };
    }
    let short = distinctive(&folded).join(" ");
    let mut aliases = vec![folded];
    if !short.is_empty() && short != aliases[0] {
        aliases.push(short);
    }
    Team {
        display: name.trim().to_string(),
        aliases,
        strict: false,
    }
}

fn same_word(a: &str, b: &str) -> bool {
    a == b || (a.len().min(b.len()) >= 4 && (a.starts_with(b) || b.starts_with(a)))
}

impl Team {
    /// Whether one side of a programme title (folded) names this team
    fn is_side(&self, side: &str) -> bool {
        let short = distinctive(side).join(" ");
        if self.aliases.iter().any(|a| a == side || *a == short) {
            return true;
        }
        if self.strict {
            return false;
        }
        // The shorter name's distinctive words all found in the longer one:
        // "Nottingham Forest" is not "Nottingham", "Manchester City" is not "Manchester United"
        let mine = distinctive(&self.aliases[0]);
        let theirs = distinctive(side);
        if mine.is_empty() || theirs.is_empty() || mine.len() != theirs.len() {
            return false;
        }
        mine.iter().all(|w| theirs.iter().any(|t| same_word(w, t)))
    }

    /// Whether a free text (folded) mentions this team
    fn is_in(&self, text: &str) -> bool {
        self.aliases
            .iter()
            .any(|a| a.len() >= 3 && has_words(text, a))
    }
}

// ---------------------------------------------------------------- guide matching

static SIDES_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\s+(?:/|-|–|—|vs\.?|contre)\s+").unwrap());

/// Other sports and women's football, whose teams carry the same names
const NOT_THIS_MATCH: &[&str] = &[
    "basket", "basketball", "nba", "euroligue", "euroleague", "rugby", "xv de france", "top 14",
    "handball", "volley", "tennis", "nfl", "hockey", "futsal", "feminin", "feminine", "feminines",
    "les bleues", "arkema", "beach soccer",
];

/// 2 when the programme names both teams, 1 for a single one on a two-sided title, else 0
fn title_score(title: &str, home: &Team, away: &Team) -> u8 {
    let parts: Vec<String> = SIDES_RE.split(title).map(fold).collect();
    if parts.len() == 2 {
        // "Ligue 1 : Nice / Paris-SG"
        let first = title
            .rsplit_once(": ")
            .map(|(_, rest)| fold(SIDES_RE.split(rest).next().unwrap_or_default()))
            .unwrap_or_else(|| parts[0].clone());
        let (a, b) = (first.as_str(), parts[1].as_str());
        let straight = (home.is_side(a), away.is_side(b));
        let swapped = (away.is_side(a), home.is_side(b));
        if straight == (true, true) || swapped == (true, true) {
            return 2;
        }
        if straight.0 || straight.1 || swapped.0 || swapped.1 {
            return 1;
        }
        return 0;
    }
    let text = fold(title);
    if home.is_in(&text) && away.is_in(&text) { 2 } else { 0 }
}

/// How well a programme fits a fixture: 0 when it is another broadcast (a replay, another
/// sport, another match)
fn listing_score(listing: &Listing, home: &Team, away: &Team, start: i64, both: bool) -> u8 {
    let lead = start - listing.start;
    // On air from shortly before kick-off and through most of the match
    if !(-20 * 60..=75 * 60).contains(&lead) || listing.stop < start + 45 * 60 {
        return 0;
    }
    let score = title_score(&listing.title, home, away);
    if score == 0 || (score == 1 && (both || !(-15 * 60..=30 * 60).contains(&lead))) {
        return 0;
    }
    let text = fold(&format!("{} {}", listing.title, listing.description));
    // Short ones as whole words; the others also inside a word ("EuroBasket")
    if NOT_THIS_MATCH
        .iter()
        .any(|w| if w.len() <= 3 { has_words(&text, w) } else { text.contains(w) }) {
        return 0;
    }
    score
}

// ---------------------------------------------------------------- stations

struct StationRule {
    re: Regex,
    label: &'static str,
    /// Airs much else than sport: only a programme naming both teams counts
    generalist: bool,
}

fn rule(re: &str, label: &'static str, generalist: bool) -> StationRule {
    StationRule {
        re: Regex::new(re).unwrap(),
        label,
        generalist,
    }
}

/// Stations that air football in France, on the folded name without quality words.
/// `{}` in a label takes the number captured.
static STATIONS: LazyLock<Vec<StationRule>> = LazyLock::new(|| {
    vec![
        rule(r"^tf1$", "TF1", true),
        rule(r"^m6$", "M6", true),
        rule(r"^canal(?: plus)?$", "Canal+", true),
        rule(r"^bein sports? (\d)$", "beIN Sports {}", false),
        rule(r"^canal(?: plus)? foot$", "Canal+ Foot", false),
        rule(r"^canal(?: plus)? sport$", "Canal+ Sport", false),
        rule(r"^canal(?: plus)? sport ?360$", "Canal+ Sport 360", false),
        rule(r"^l ?equipe(?: 21| tv)?$", "L'Équipe", true),
        rule(r"^rmc sport(?: live)? (\d)$", "RMC Sport {}", false),
        rule(r"^eurosport (\d)$", "Eurosport {}", false),
        rule(r"^canal(?: plus)? premier ?league$", "Canal+ Premier League", false),
        rule(r"^w9$", "W9", true),
        rule(r"^tmc$", "TMC", true),
        rule(r"^france (2|3)$", "France {}", true),
        rule(r"^ligue ?1? ?plus(?: (\d+))?$", "Ligue 1+ {}", false),
        rule(r"^bein sports? max (\d+)$", "beIN Sports Max {}", false),
        rule(r"^l ?equipe foot$", "L'Équipe Foot", false),
        rule(r"^dazn (\d)(?: live)?$", "DAZN {}", false),
    ]
});

/// SQL patterns wide enough to bring every station above
const STATION_LIKES: &[&str] = &[
    "%canal%", "%bein%", "%ligue%", "%rmc sport%", "%eurosport%", "%dazn%", "%equipe%",
    "%tf1%", "%m6%", "%w9%", "%tmc%", "%france 2%", "%france 3%",
];

const QUALITY_WORDS: &[&str] = &[
    "hd", "fhd", "uhd", "sd", "4k", "full", "ultra", "hevc", "h265", "fr", "b",
];

static SHIFTED_RE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\s\+\s?\d+\s*$").unwrap());
static DASH_PREFIX_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^\s*([A-Za-z]{2,3})\s*[-:]\s+(.+)$").unwrap());

/// The channel's own name once its country tag is removed; None when the tag is another
/// one than `code` (`C+ CAR| beIN SPORTS 1`: an overseas copy with its own schedule)
fn untagged<'a>(name: &'a str, code: Option<&str>) -> Option<&'a str> {
    let accepts = |tag: &str| {
        let tag: String = tag
            .chars()
            .filter(|c| !c.is_whitespace() && !matches!(c, '|' | '┃' | '[' | ']'))
            .collect();
        match code {
            _ if tag.is_empty() => true,
            Some(code) => tag.eq_ignore_ascii_case(code),
            None => tag.len() <= 3 && tag.chars().all(|c| c.is_ascii_alphabetic()),
        }
    };
    if let Some(at) = name.rfind(['|', '┃', ']']) {
        let rest = &name[at + name[at..].chars().next().map_or(1, char::len_utf8)..];
        return accepts(&name[..at]).then_some(rest);
    }
    if let Some(c) = DASH_PREFIX_RE.captures(name) {
        let tag = c.get(1).unwrap().as_str();
        if tag.chars().all(|c| c.is_ascii_uppercase()) {
            return accepts(tag).then(|| c.get(2).unwrap().as_str());
        }
    }
    Some(name)
}

/// Station a channel is a variant of, and whether it is a generalist one
#[derive(Debug, PartialEq)]
struct StationName {
    label: String,
    generalist: bool,
    /// Place of its rule: the stations most likely to air a match come first
    rank: usize,
}

fn station(name: &str, code: Option<&str>) -> Option<StationName> {
    let rest = untagged(name, code)?;
    // `TF1 HD +4`: the same programmes hours later
    if SHIFTED_RE.is_match(rest) {
        return None;
    }
    let folded = fold(&rest.replace('+', " plus "));
    let words: Vec<&str> = folded
        .split(' ')
        .filter(|w| !QUALITY_WORDS.contains(w))
        .collect();
    let key = words.join(" ");
    STATIONS.iter().enumerate().find_map(|(rank, rule)| {
        let c = rule.re.captures(&key)?;
        let n = c.get(1).map_or("1", |m| m.as_str());
        Some(StationName {
            label: rule.label.replace("{}", n),
            generalist: rule.generalist,
            rank,
        })
    })
}

/// Variants ordered by what plays best: HD first, 4K next (heavier), SD last
fn quality_rank(name: &str) -> u8 {
    let folded = fold(name);
    let has = |w: &str| has_words(&folded, w);
    if has("fhd") || has("full hd") {
        0
    } else if has("hd") {
        1
    } else if has("uhd") || has("4k") {
        2
    } else if has("sd") {
        4
    } else {
        3
    }
}

#[derive(Clone)]
struct Station {
    label: String,
    generalist: bool,
    rank: usize,
    source_id: i64,
    /// Best variant first
    variants: Vec<Channel>,
}

fn group_stations(channels: Vec<Channel>, code: Option<&str>) -> Vec<Station> {
    let mut stations: Vec<Station> = Vec::new();
    let mut index: HashMap<(i64, String), usize> = HashMap::new();
    for channel in channels {
        let (Some(source_id), Some(name)) = (channel.source_id, station(&channel.name, code))
        else {
            continue;
        };
        let at = *index.entry((source_id, name.label.clone())).or_insert_with(|| {
            stations.push(Station {
                label: name.label,
                generalist: name.generalist,
                rank: name.rank,
                source_id,
                variants: Vec::new(),
            });
            stations.len() - 1
        });
        stations[at].variants.push(channel);
    }
    for s in &mut stations {
        s.variants.sort_by_key(|c| quality_rank(&c.name));
    }
    stations.sort_by_key(|s| s.rank);
    stations.truncate(MAX_STATIONS);
    stations
}

// ---------------------------------------------------------------- event channels

static NAME_DATE_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})").unwrap());

/// Channels some providers open per event, named after it:
/// `DAZN FR 013|  Toulouse FC vs. Strasbourg sur Ligue 1+ | Ligue 1+ (2026-11-06 20:45:00)`
fn event_channel<'a>(
    channels: &'a [(String, Channel)],
    home: &Team,
    away: &Team,
    start: i64,
) -> Option<&'a Channel> {
    channels
        .iter()
        .find(|(folded, channel)| {
            if folded.starts_with("end ") || !home.is_in(folded) || !away.is_in(folded) {
                return false;
            }
            // A date in the name must be the match's: these channels are reused day after day
            match NAME_DATE_RE.captures(&channel.name) {
                Some(c) => NaiveDateTime::parse_from_str(
                    &format!("{} {}", &c[1], &c[2]),
                    "%Y-%m-%d %H:%M",
                )
                .ok()
                .and_then(|t| Local.from_local_datetime(&t).single())
                .is_some_and(|t| (t.timestamp() - start).abs() <= 3 * 3600),
                None => true,
            }
        })
        .map(|(_, channel)| channel)
}

// ---------------------------------------------------------------- calendar

type FixtureCache = HashMap<(usize, String), (Instant, Vec<Fixture>)>;
static FIXTURES: LazyLock<Mutex<FixtureCache>> = LazyLock::new(|| Mutex::new(HashMap::new()));

type GuideCache = HashMap<(i64, String), (Instant, Vec<Listing>)>;
static GUIDES: LazyLock<Mutex<GuideCache>> = LazyLock::new(|| Mutex::new(HashMap::new()));
static FILLING: AtomicBool = AtomicBool::new(false);

fn as_score(value: &serde_json::Value) -> Option<i64> {
    value
        .as_i64()
        .or_else(|| value.as_str().and_then(|s| s.trim().parse().ok()))
}

fn to_fixture(m: ApiMatch, competition: usize) -> Option<Fixture> {
    let (home, away) = (m.home?, m.away?);
    if YOUTH_RE.is_match(&home) || YOUTH_RE.is_match(&away) {
        return None;
    }
    let start = DateTime::parse_from_rfc3339(m.time.as_deref()?).ok()?.timestamp();
    Some(Fixture {
        id: m.url.unwrap_or_else(|| format!("{home}-{away}-{start}")),
        home_score: as_score(&m.home_score),
        away_score: as_score(&m.away_score),
        home,
        away,
        home_logo: m.home_logo.filter(|l| l.starts_with("https://")),
        away_logo: m.away_logo.filter(|l| l.starts_with("https://")),
        competition,
        start,
        status: m.status.unwrap_or_default(),
        status_text: m.status_text,
    })
}

/// `pause` grows with each refusal, unless the calendar says how long to wait
async fn get_day(client: &reqwest::Client, url: reqwest::Url, pause: Duration) -> Result<ApiDay> {
    let mut attempt = 1;
    loop {
        let response = client.get(url.clone()).send().await?;
        let status = response.status();
        let refused = status == StatusCode::TOO_MANY_REQUESTS || status.is_server_error();
        if !refused || attempt == CALENDAR_ATTEMPTS {
            return Ok(response.error_for_status()?.json().await?);
        }
        let asked = response
            .headers()
            .get(RETRY_AFTER)
            .and_then(|v| v.to_str().ok()?.trim().parse().ok())
            .map(Duration::from_secs);
        tokio::time::sleep(asked.unwrap_or(pause * attempt).min(MAX_PAUSE)).await;
        attempt += 1;
    }
}

async fn fetch_day(client: reqwest::Client, competition: usize, date: String) -> Result<Vec<Fixture>> {
    let url = reqwest::Url::parse_with_params(
        API,
        [
            ("sport", "football"),
            ("date", date.as_str()),
            ("competition", COMPETITIONS[competition].slug),
            ("limit", "200"),
        ],
    )?;
    Ok(get_day(&client, url, REFUSED_PAUSE)
        .await?
        .matches
        .into_iter()
        .filter_map(|m| to_fixture(m, competition))
        .collect())
}

/// UTC days from `first`
fn dates_from(first: NaiveDate, count: usize) -> Vec<String> {
    first
        .iter_days()
        .take(count)
        .map(|d| d.format("%Y-%m-%d").to_string())
        .collect()
}

/// Fixtures of these UTC days for every competition, and how many answers are missing
async fn fixtures(now: DateTime<Utc>, dates: &[String], ttl: Duration) -> Result<(Vec<Fixture>, usize)> {
    let ts = now.timestamp();
    let today = (now - ChronoDuration::seconds(PAST_SECONDS)).format("%Y-%m-%d").to_string();
    let running = |day: &[Fixture]| {
        day.iter()
            .any(|f| f.status != "finished" && f.start <= ts && ts < f.start + PAST_SECONDS)
    };
    let mut list = Vec::new();
    let mut keys = Vec::new();
    {
        let mut cache = FIXTURES.lock().unwrap();
        cache.retain(|(_, date), _| *date >= today);
        // Soonest day first: it is the one worth having if the calendar refuses the rest
        for date in dates {
            for c in 0..COMPETITIONS.len() {
                let key = (c, date.clone());
                match cache.get(&key) {
                    Some((at, day)) if at.elapsed() < if running(day) { LIVE_TTL } else { ttl } => {
                        list.extend(day.iter().cloned())
                    }
                    _ => keys.push(key),
                }
            }
        }
    }
    let client = http_client_builder()
        .timeout(Duration::from_secs(20))
        .user_agent("Mozilla/5.0 (compatible; iptv-client)")
        .build()?;
    // Futures built up front: a stream mapping over borrowed items does not type-check
    // inside a tauri command
    let mut jobs = Vec::new();
    let begin = tokio::time::Instant::now();
    for (i, (c, date)) in keys.iter().enumerate() {
        let (client, c, date) = (client.clone(), *c, date.clone());
        jobs.push(async move {
            tokio::time::sleep_until(begin + SPACING * i as u32).await;
            ((c, date.clone()), fetch_day(client, c, date).await)
        });
    }
    let results: Vec<((usize, String), Result<Vec<Fixture>>)> = stream::iter(jobs)
        .buffer_unordered(PARALLEL)
        .collect()
        .await;
    let mut failed = 0;
    let mut cache = FIXTURES.lock().unwrap();
    for (key, result) in results {
        match result {
            Ok(day) => {
                list.extend(day.iter().cloned());
                cache.insert(key, (Instant::now(), day));
            }
            // The last answer is better than none
            Err(e) => match cache.get(&key) {
                Some((_, day)) => list.extend(day.iter().cloned()),
                None => {
                    failed += 1;
                    log(format!("Football calendar, {} {}: {e:?}", COMPETITIONS[key.0].slug, key.1));
                }
            },
        }
    }
    list.sort_by(|a, b| a.start.cmp(&b.start).then_with(|| a.id.cmp(&b.id)));
    list.dedup_by(|a, b| a.id == b.id);
    Ok((list, failed))
}

/// The first day with matches after the coming hours, one day at a time to spare the calendar
async fn next_fixtures(now: DateTime<Utc>) -> Result<Vec<Fixture>> {
    let ahead = now + ChronoDuration::seconds(AHEAD_SECONDS);
    for date in dates_from(ahead.date_naive(), NEXT_DAYS) {
        let (mut list, failed) = fixtures(now, &[date], NEXT_TTL).await?;
        list.retain(|f| f.status != "finished" && f.start > ahead.timestamp());
        if !list.is_empty() {
            return Ok(list);
        }
        if failed > 0 {
            bail!(UNREACHABLE);
        }
    }
    Ok(Vec::new())
}

/// Matches of the lesser competitions are left out while no channel airs them, unless that
/// leaves nothing to show. Each event comes with whether it is listed in any case.
fn displayed(events: Vec<(SportEvent, bool)>) -> Vec<SportEvent> {
    let listed = |(event, always): &(SportEvent, bool)| *always || event.channel.is_some();
    let any = events.iter().any(listed);
    events
        .into_iter()
        .filter(|e| !any || listed(e))
        .map(|(event, _)| event)
        .take(MAX_EVENTS)
        .collect()
}

// ---------------------------------------------------------------- provider side

fn live_channels(source_ids: &[i64], code: Option<&str>, likes: &[&str]) -> Result<Vec<Channel>> {
    if source_ids.is_empty() {
        return Ok(Vec::new());
    }
    let conn = sql::get_conn()?;
    let country = country::sql_filter(
        &conn,
        source_ids,
        &[media_type::LIVESTREAM],
        code,
        "group_id",
    )?;
    let query = format!(
        "SELECT * FROM channels
        WHERE media_type = {} AND COALESCE(hidden, 0) = 0 AND url IS NOT NULL
        AND source_id IN ({}){country}
        AND ({})
        ORDER BY id LIMIT 6000",
        media_type::LIVESTREAM,
        sql::generate_placeholders(source_ids.len()),
        vec!["name LIKE ?"; likes.len()].join(" OR "),
    );
    let mut params: Vec<&dyn rusqlite::ToSql> = sql::to_to_sql(source_ids);
    params.extend(sql::to_to_sql(likes));
    let rows = conn
        .prepare(&query)?
        .query_map(params_from_iter(params), sql::row_to_channel)?
        .filter_map(Result::ok)
        .collect();
    Ok(rows)
}

/// The station's guide, from the first of its variants the provider has one for
async fn station_guide(source: Source, station: &Station) -> Result<Vec<Listing>> {
    let mut error = None;
    for variant in station.variants.iter().take(GUIDE_ATTEMPTS) {
        let Some(stream_id) = variant.stream_id else {
            continue;
        };
        let mut answer = xtream::get_listings(source.clone(), stream_id).await;
        if answer.is_err() {
            // Throttled, most often: once more after a breath
            tokio::time::sleep(THROTTLE_PAUSE).await;
            answer = xtream::get_listings(source.clone(), stream_id).await;
        }
        match answer {
            Ok(list) if !list.is_empty() => return Ok(list),
            Ok(_) => {}
            Err(e) => {
                error = Some(e);
                break;
            }
        }
    }
    // None of its variants has a guide, unless one could not be asked
    error.map_or(Ok(Vec::new()), Err)
}

fn guide_key(s: &Station) -> (i64, String) {
    (s.source_id, s.label.clone())
}

/// Asks the provider for the guides in the background, a few at a time: a provider
/// throttles bursts, and the calendar is worth showing before every station has answered
async fn fill_guides(stations: Vec<Station>) {
    let mut sources: HashMap<i64, Option<Source>> = HashMap::new();
    for s in &stations {
        sources.entry(s.source_id).or_insert_with(|| {
            sql::get_source_from_id(s.source_id)
                .ok()
                .filter(|src| src.source_type == source_type::XTREAM)
        });
    }
    let mut jobs = Vec::new();
    for s in &stations {
        let source = sources.get(&s.source_id).cloned().flatten();
        jobs.push(async move {
            let answer = match source {
                Some(source) => station_guide(source, s).await,
                // Not a provider with a guide per channel
                None => Ok(Vec::new()),
            };
            // A failure is not kept: asked again at the next refresh, an older guide
            // still serving meanwhile
            if let Ok(list) = answer {
                GUIDES
                    .lock()
                    .unwrap()
                    .insert(guide_key(s), (Instant::now(), list));
            }
        });
    }
    stream::iter(jobs)
        .buffer_unordered(PROVIDER_PARALLEL)
        .collect::<Vec<()>>()
        .await;
    FILLING.store(false, Ordering::SeqCst);
}

/// The guides held for the stations, whatever their age, and whether some are being asked
fn guides(stations: &[Station]) -> (Vec<Vec<Listing>>, bool) {
    let mut missing = Vec::new();
    let held: Vec<Vec<Listing>> = {
        let cache = GUIDES.lock().unwrap();
        stations
            .iter()
            .map(|s| match cache.get(&guide_key(s)) {
                Some((at, list)) => {
                    if at.elapsed() >= if list.is_empty() { NO_GUIDE_TTL } else { GUIDE_TTL } {
                        missing.push(s.clone());
                    }
                    list.clone()
                }
                None => {
                    missing.push(s.clone());
                    Vec::new()
                }
            })
            .collect()
    };
    if !missing.is_empty() && !FILLING.swap(true, Ordering::SeqCst) {
        tauri::async_runtime::spawn(fill_guides(missing));
    }
    (held, FILLING.load(Ordering::SeqCst))
}

/// The station airing the fixture: the best-fitting programme, the first station on a tie
fn airing<'a>(
    stations: &'a [Station],
    guides: &[Vec<Listing>],
    home: &Team,
    away: &Team,
    start: i64,
) -> Option<&'a Channel> {
    let mut best: Option<(u8, &Channel)> = None;
    for (station, guide) in stations.iter().zip(guides) {
        let score = guide
            .iter()
            .map(|l| listing_score(l, home, away, start, station.generalist))
            .max()
            .unwrap_or(0);
        if score > best.map_or(0, |(s, _)| s)
            && let Some(channel) = station.variants.first()
        {
            best = Some((score, channel));
        }
    }
    best.map(|(_, c)| c)
}

/// The coming football matches of the followed competitions with the channel airing each,
/// soonest first. `country` is the category tag the channels are taken from.
pub async fn events(source_ids: Vec<i64>, country: Option<String>) -> Result<SportsBoard> {
    let now = Utc::now();
    let ts = now.timestamp();
    let first = (now - ChronoDuration::seconds(PAST_SECONDS)).date_naive();
    let last = (now + ChronoDuration::seconds(AHEAD_SECONDS)).date_naive();
    let dates = dates_from(first, (last - first).num_days() as usize + 1);
    let (list, failed) = fixtures(now, &dates, FIXTURES_TTL).await?;
    let mut wanted: Vec<Fixture> = list
        .into_iter()
        .filter(|f| {
            f.status != "finished"
                && f.start <= ts + AHEAD_SECONDS
                && (f.start >= ts - PAST_SECONDS || f.status == "live")
        })
        .collect();
    let upcoming = wanted.is_empty();
    if upcoming {
        // "No match" is only said when every competition answered
        if failed > 0 {
            bail!(UNREACHABLE);
        }
        wanted = next_fixtures(now).await?;
        if wanted.is_empty() {
            return Ok(SportsBoard::default());
        }
    }
    let code = country.as_deref().filter(|c| !c.is_empty());
    let stations = group_stations(live_channels(&source_ids, code, STATION_LIKES)?, code);
    let named: Vec<(String, Channel)> = live_channels(&source_ids, code, &["% vs %", "% vs. %"])?
        .into_iter()
        .map(|c| (fold(&c.name), c))
        .collect();
    let (guides, pending) = guides(&stations);

    let list: Vec<(SportEvent, bool)> = wanted
        .into_iter()
        .map(|f| {
            let (home, away) = (team(&f.home), team(&f.away));
            let channel = airing(&stations, &guides, &home, &away, f.start)
                .or_else(|| event_channel(&named, &home, &away, f.start))
                .cloned();
            let france = [&home, &away].iter().any(|t| t.aliases[0] == "france");
            let always = COMPETITIONS[f.competition].always || france;
            let live = f.status == "live" || (f.start <= ts && ts < f.start + MATCH_SECONDS);
            let event = SportEvent {
                id: f.id,
                home: home.display,
                away: away.display,
                home_logo: f.home_logo,
                away_logo: f.away_logo,
                home_score: f.home_score.filter(|_| live),
                away_score: f.away_score.filter(|_| live),
                competition: COMPETITIONS[f.competition].label.to_string(),
                start: f.start,
                live,
                status_text: f.status_text.filter(|_| f.status == "live"),
                channel,
            };
            (event, always)
        })
        .collect();
    Ok(SportsBoard {
        events: displayed(list),
        pending,
        upcoming,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn listing(start: i64, minutes: i64, title: &str, description: &str) -> Listing {
        Listing {
            start,
            stop: start + minutes * 60,
            title: title.to_string(),
            description: description.to_string(),
        }
    }

    fn channel(id: i64, name: &str) -> Channel {
        Channel {
            id: Some(id),
            name: name.to_string(),
            source_id: Some(1),
            stream_id: Some(id as u64),
            ..Default::default()
        }
    }

    #[test]
    fn folds_accents_and_small_capitals() {
        assert_eq!(fold("L'ÉQUIPE  LIVE 1"), "l equipe live 1");
        assert_eq!(fold("CANAL+ LIVE 15ᵁᴴᴰ"), "canal live 15 uhd");
        assert_eq!(fold("Ligue 1+ 1 ʜᴅ"), "ligue 1 1 hd");
        assert_eq!(fold("Türkiye / Côte d'Ivoire"), "turkiye cote d ivoire");
    }

    #[test]
    fn reads_the_station_of_a_channel_name() {
        let s = |name: &str| station(name, Some("FR")).map(|n| n.label);
        assert_eq!(s("|FR| beIN Sports 1 ᴴᴰ").as_deref(), Some("beIN Sports 1"));
        assert_eq!(s("|FR| BEIN SPORTS ᵁᴴᴰ 1").as_deref(), Some("beIN Sports 1"));
        assert_eq!(s("|FR| BEIN SPORT 2ˢᴰ").as_deref(), Some("beIN Sports 2"));
        assert_eq!(s("|FR| BeIN Sport Max 10 ᴴᴰ").as_deref(), Some("beIN Sports Max 10"));
        assert_eq!(s("|FR| canal+ FOOT UHD").as_deref(), Some("Canal+ Foot"));
        assert_eq!(s("|FR| CANAL  SPORT ˢᴰ").as_deref(), Some("Canal+ Sport"));
        assert_eq!(s("|FR| CANAL+ SPORT360 ᴴᴰ").as_deref(), Some("Canal+ Sport 360"));
        assert_eq!(s("FR| Ligue 1+ 1 ʜᴅ").as_deref(), Some("Ligue 1+ 1"));
        assert_eq!(s("LIGUE1+ HD").as_deref(), Some("Ligue 1+ 1"));
        assert_eq!(s("LIGUE1+ 3  Full HD").as_deref(), Some("Ligue 1+ 3"));
        assert_eq!(s("FR| LIGUE + 2 ULTRA ᵁᴴᴰ").as_deref(), Some("Ligue 1+ 2"));
        assert_eq!(s("|FR| RMC SPORT LIVE  2 ᵁᴴᴰ").as_deref(), Some("RMC Sport 2"));
        assert_eq!(s("|FR| L\\'EQUIPE ᵁᴴᴰ").as_deref(), Some("L'Équipe"));
        assert_eq!(s("FR - L'Equipe").as_deref(), Some("L'Équipe"));
        assert_eq!(s("FR |DAZN 1  FR LIVE FHD").as_deref(), Some("DAZN 1"));
        assert_eq!(s("|FR| TF1 HD").as_deref(), Some("TF1"));
        assert_eq!(s("|FR| France 2 HD").as_deref(), Some("France 2"));
    }

    #[test]
    fn leaves_out_copies_and_other_channels() {
        let s = |name: &str| station(name, Some("FR"));
        // Overseas copies, another country's tag
        assert_eq!(s("C+ CAR| beIN SPORTS 1 ᴴᴰ"), None);
        assert_eq!(s("FR-CAR| bein sports 1"), None);
        assert_eq!(s("|SFR| bein sports-1 HD"), None);
        // Shifted in time, delayed
        assert_eq!(s("|FR| TF1 HD +4"), None);
        assert_eq!(s("CANAL+ ᴴᴰ |-12H|"), None);
        // Not stations that air matches
        assert_eq!(s("|FR| TF1 SERIES ᵁᴴᴰ"), None);
        assert_eq!(s("|FR| CANAL+ CINEMA ᴴᴰ"), None);
        assert_eq!(s("|FR| FRANCE 24 HD"), None);
        assert_eq!(s("|FR| RMC TALK SPORT HD"), None);
    }

    #[test]
    fn groups_variants_best_quality_first() {
        let stations = group_stations(
            vec![
                channel(1, "|FR| BEIN SPORTS ᵁᴴᴰ 1"),
                channel(2, "|FR| BEIN SPORT 1 ˢᴰ"),
                channel(3, "|FR| beIN Sports 1 ᴴᴰ"),
                channel(4, "|FR| beIN Sports 2 ᴴᴰ"),
                channel(5, "|FR| Gulli"),
            ],
            Some("FR"),
        );
        assert_eq!(stations.len(), 2);
        let ids: Vec<i64> = stations[0].variants.iter().filter_map(|c| c.id).collect();
        assert_eq!(ids, vec![3, 1, 2]);
    }

    #[test]
    fn names_teams_the_french_way() {
        assert_eq!(team("Italy").display, "Italie");
        assert_eq!(team("Paris Saint Germain").display, "Paris SG");
        assert_eq!(team("Juventus").display, "Juventus");
    }

    #[test]
    fn matches_titles_to_fixtures() {
        let score = |title: &str, home: &str, away: &str| title_score(title, &team(home), &team(away));
        assert_eq!(score("Italie / France", "Italy", "France"), 2);
        assert_eq!(score("France / Turquie", "France", "Turkiye"), 2);
        assert_eq!(score("République tchèque / Espagne", "Czechia", "Spain"), 2);
        assert_eq!(score("RD Congo / Sierra Leone", "Democratic Republic of the Congo", "Sierra Leone"), 2);
        assert_eq!(score("Côte d'Ivoire / Gambie", "Cote d'Ivoire", "Gambia"), 2);
        assert_eq!(score("Villarreal / Paris-SG", "Villarreal CF", "Paris Saint Germain"), 2);
        assert_eq!(score("Bayer Leverkusen / Marseille", "Bayer 04 Leverkusen", "Marseille"), 2);
        assert_eq!(score("Rennes / Olympiakos", "Stade Rennais FC", "Olympiacos Piraeus"), 2);
        assert_eq!(score("Nottingham Forest / Manchester City", "Nottingham Forest", "Manchester City"), 2);
        assert_eq!(score("Ligue 1 : Nice - Paris-SG", "OGC Nice", "Paris Saint Germain"), 2);
        assert_eq!(score("Real Sociedad / Lyon", "Real Sociedad", "Lyon"), 2);
        // The guide lists them the other way round
        assert_eq!(score("France / Italie", "Italy", "France"), 2);
        // One team only
        assert_eq!(score("Italie / Belgique", "Italy", "France"), 1);
        // Namesakes are other clubs
        assert_eq!(score("Paris FC / Manchester United", "Paris Saint Germain", "Manchester City"), 0);
        assert_eq!(score("Inter Milan / Real Madrid", "AC Milan", "Real Sociedad"), 0);
        assert_eq!(score("Magazine du football", "Italy", "France"), 0);
    }

    #[test]
    fn keeps_the_live_broadcast_only() {
        let (home, away) = (team("Italy"), team("France"));
        let kick = 1_000_000;
        let fits = |l: &Listing| listing_score(l, &home, &away, kick, false);
        // On air ten minutes before kick-off
        assert_eq!(fits(&listing(kick - 600, 135, "Italie / France", "Ligue des Nations")), 2);
        // The next day's replay
        assert_eq!(fits(&listing(kick + 16 * 3600, 120, "Italie / France", "")), 0);
        // Ends at half-time: a magazine before another programme
        assert_eq!(fits(&listing(kick - 600, 40, "Italie / France", "")), 0);
        // Another sport at the same hour
        assert_eq!(
            fits(&listing(kick - 600, 120, "France / Grande-Bretagne", "Qualification à l'EuroBasket 2027")),
            0
        );
        assert_eq!(
            fits(&listing(kick, 120, "Italie / France", "Le Classique du football féminin")),
            0
        );
        // One team named: close to kick-off only, never on a generalist station
        let one = listing(kick - 600, 135, "Italie / Bleus", "");
        assert_eq!(listing_score(&one, &home, &away, kick, false), 1);
        assert_eq!(listing_score(&one, &home, &away, kick, true), 0);
    }

    #[test]
    fn picks_the_station_whose_guide_names_the_match() {
        let stations = group_stations(
            vec![channel(1, "|FR| TF1 HD"), channel(2, "|FR| beIN Sports 1 ᴴᴰ")],
            Some("FR"),
        );
        let kick = 1_000_000;
        let guides = vec![
            vec![listing(kick - 600, 135, "Italie / France", "")],
            vec![listing(kick - 600, 135, "Angleterre / Croatie", "")],
        ];
        let found = airing(&stations, &guides, &team("Italy"), &team("France"), kick);
        assert_eq!(found.and_then(|c| c.id), Some(1));
        let found = airing(&stations, &guides, &team("England"), &team("Croatia"), kick);
        assert_eq!(found.and_then(|c| c.id), Some(2));
        assert!(airing(&stations, &guides, &team("Spain"), &team("Portugal"), kick).is_none());
    }

    #[test]
    fn finds_a_channel_named_after_the_match() {
        let kick = Local
            .with_ymd_and_hms(2026, 11, 6, 20, 45, 0)
            .unwrap()
            .timestamp();
        let named: Vec<(String, Channel)> = [
            "DAZN FR 013|  Toulouse FC vs. Strasbourg sur Ligue 1+ | Ligue 1+ (2026-11-06 20:45:00)",
            "End | Lyon vs. Marseille | all | PRIME-FR",
            "Live Football 03 : France vs Belgium  19:45 pm",
        ]
        .iter()
        .enumerate()
        .map(|(i, n)| (fold(n), channel(i as i64, n)))
        .collect();
        let find = |home: &str, away: &str, start: i64| {
            event_channel(&named, &team(home), &team(away), start).and_then(|c| c.id)
        };
        assert_eq!(find("Toulouse FC", "RC Strasbourg Alsace", kick), Some(0));
        // Same teams a week later: the dated channel is an old one
        assert_eq!(find("Toulouse FC", "RC Strasbourg Alsace", kick + 7 * 86400), None);
        // Over
        assert_eq!(find("Lyon", "Marseille", kick), None);
        assert_eq!(find("France", "Belgium", kick), Some(2));
    }

    #[test]
    fn hides_unaired_lesser_matches_unless_nothing_else() {
        let event = |id: &str, channel: Option<Channel>| SportEvent {
            id: id.to_string(),
            home: "A".into(),
            away: "B".into(),
            home_logo: None,
            away_logo: None,
            home_score: None,
            away_score: None,
            competition: "Premier League".into(),
            start: 0,
            live: false,
            status_text: None,
            channel,
        };
        let ids = |list: Vec<(SportEvent, bool)>| -> Vec<String> {
            displayed(list).into_iter().map(|e| e.id).collect()
        };
        let aired = || event("aired", Some(channel(1, "TF1")));
        assert_eq!(ids(vec![(event("a", None), false), (aired(), false), (event("b", None), true)]), ["aired", "b"]);
        assert_eq!(ids(vec![(event("a", None), false), (event("b", None), false)]), ["a", "b"]);
        assert!(ids(vec![]).is_empty());
    }

    #[test]
    fn lists_days_across_months() {
        let first = NaiveDate::from_ymd_opt(2026, 12, 30).unwrap();
        assert_eq!(dates_from(first, 3), ["2026-12-30", "2026-12-31", "2027-01-01"]);
    }

    /// Answers 429 `refusals` times, then an empty day; counts the requests
    async fn busy_calendar(refusals: usize) -> (reqwest::Url, std::sync::Arc<std::sync::atomic::AtomicUsize>) {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = reqwest::Url::parse(&format!("http://{}/", listener.local_addr().unwrap())).unwrap();
        let hits = std::sync::Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let counter = hits.clone();
        tokio::spawn(async move {
            loop {
                let (mut sock, _) = listener.accept().await.unwrap();
                let n = counter.fetch_add(1, Ordering::SeqCst);
                let mut buf = [0u8; 4096];
                let _ = sock.read(&mut buf).await;
                let status = if n < refusals { "429 Too Many Requests" } else { "200 OK" };
                let body = r#"{"matches":[]}"#;
                let answer = format!("HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len());
                let _ = sock.write_all(answer.as_bytes()).await;
                let _ = sock.shutdown().await;
            }
        });
        (url, hits)
    }

    #[tokio::test]
    async fn asks_again_when_the_calendar_refuses() {
        let pause = Duration::from_millis(5);
        let client = reqwest::Client::new();
        let (url, hits) = busy_calendar(2).await;
        assert!(get_day(&client, url, pause).await.unwrap().matches.is_empty());
        assert_eq!(hits.load(Ordering::SeqCst), 3);
        let (url, hits) = busy_calendar(usize::MAX).await;
        assert!(get_day(&client, url, pause).await.is_err());
        assert_eq!(hits.load(Ordering::SeqCst), CALENDAR_ATTEMPTS as usize);
    }

    /// Reads the app's database, calls the calendar and the provider:
    /// `cargo test --lib real_board -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn real_board() {
        let rt = tokio::runtime::Runtime::new().unwrap();
        rt.block_on(async {
            for _ in 0..2 {
                let begin = Instant::now();
                let board = events(vec![1], Some("FR".into())).await.unwrap();
                println!("{:?} upcoming={} pending={}", begin.elapsed(), board.upcoming, board.pending);
                for e in &board.events {
                    println!("  {} | {} - {} | {} | {:?}", e.competition, e.home, e.away,
                        Local.timestamp_opt(e.start, 0).unwrap(), e.channel.as_ref().map(|c| &c.name));
                }
                tokio::time::sleep(Duration::from_secs(12)).await;
            }
        });
    }

    #[test]
    fn reads_a_fixture_and_skips_youth_teams() {
        let api = |home: &str| ApiMatch {
            home: Some(home.to_string()),
            away: Some("France".to_string()),
            home_logo: Some("https://img.example/a.png".to_string()),
            away_logo: Some("http://img.example/b.png".to_string()),
            home_score: serde_json::json!(null),
            away_score: serde_json::json!("2"),
            status: Some("upcoming".to_string()),
            status_text: None,
            time: Some("2026-11-12T19:45:00+00:00".to_string()),
            url: Some("/football/match/x/".to_string()),
        };
        let f = to_fixture(api("Italy"), 0).unwrap();
        assert_eq!(f.start, 1_794_512_700);
        assert_eq!(f.away_score, Some(2));
        assert!(f.home_logo.is_some());
        // Only https images reach the page
        assert!(f.away_logo.is_none());
        assert!(to_fixture(api("Italy U21"), 0).is_none());
        assert!(to_fixture(api("Italy Women"), 0).is_none());
    }
}
