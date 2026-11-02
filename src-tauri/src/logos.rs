//! Provider channel name cleaning and iptv-org logo index.

use serde::Deserialize;
use std::collections::{HashMap, HashSet};

const QUALITY_TOKENS: &[&str] = &[
    "hd", "fhd", "uhd", "sd", "4k", "8k", "hevc", "h265", "h264", "raw", "vip", "backup", "multi",
    "50fps", "60fps",
];
const PRIORITY_COUNTRIES: &[&str] = &["FR", "BE", "CH", "LU", "MC", "CA"];
const FUZZY_THRESHOLD: f64 = 0.88;
/// Posting lists longer than this are ignored for fuzzy candidates (unless nothing else is left).
const MAX_POSTING: usize = 500;
/// Safety cap on similarity computations per lookup.
const MAX_SCORED: usize = 3000;

fn is_decorative(c: char) -> bool {
    matches!(
        c as u32,
        0x1D00..=0x1DBF | 0x2070..=0x209F | 0x02B0..=0x02FF | 0x0300..=0x036F | 0x0280..=0x029F | 0x2C7C..=0x2C7D
    )
}

fn strip_diacritic(c: char) -> char {
    match c {
        'à' | 'á' | 'â' | 'ã' | 'ä' | 'å' | 'ā' | 'ă' | 'ą' => 'a',
        'ç' | 'ć' | 'ĉ' | 'ċ' | 'č' => 'c',
        'ď' | 'đ' => 'd',
        'è' | 'é' | 'ê' | 'ë' | 'ē' | 'ĕ' | 'ė' | 'ę' | 'ě' => 'e',
        'ĝ' | 'ğ' | 'ġ' | 'ģ' => 'g',
        'ĥ' | 'ħ' => 'h',
        'ì' | 'í' | 'î' | 'ï' | 'ĩ' | 'ī' | 'ĭ' | 'į' | 'ı' => 'i',
        'ĵ' => 'j',
        'ķ' => 'k',
        'ĺ' | 'ļ' | 'ľ' | 'ŀ' | 'ł' => 'l',
        'ñ' | 'ń' | 'ņ' | 'ň' => 'n',
        'ò' | 'ó' | 'ô' | 'õ' | 'ö' | 'ø' | 'ō' | 'ŏ' | 'ő' => 'o',
        'ŕ' | 'ŗ' | 'ř' => 'r',
        'ś' | 'ŝ' | 'ş' | 'š' => 's',
        'ţ' | 'ť' | 'ŧ' => 't',
        'ù' | 'ú' | 'û' | 'ü' | 'ũ' | 'ū' | 'ŭ' | 'ů' | 'ű' | 'ų' => 'u',
        'ŵ' => 'w',
        'ý' | 'ÿ' | 'ŷ' => 'y',
        'ź' | 'ż' | 'ž' => 'z',
        _ => c,
    }
}

/// Removes a leading `xxx:` / `xxx |` prefix (2 to 6 alphanumeric or `/` chars).
fn strip_prefix(s: &str) -> &str {
    let mut count = 0;
    for (i, c) in s.char_indices() {
        if c.is_alphanumeric() || c == '/' {
            count += 1;
            if count > 6 {
                return s;
            }
        } else {
            if count < 2 {
                return s;
            }
            let rest = s[i..].trim_start();
            return match rest.strip_prefix([':', '|']) {
                Some(r) => r,
                None => s,
            };
        }
    }
    s
}

const SEPARATOR_CHARS: &[char] = &['#', '=', '-', '*', '~', '_', '•', '★'];

/// Playlist section headers such as `##### FRANCE #####` are not channels.
fn is_separator(name: &str) -> bool {
    let t = name.trim();
    let run = |it: &mut dyn Iterator<Item = char>| it.take_while(|c| SEPARATOR_CHARS.contains(c)).count();
    if run(&mut t.chars()) >= 2 || run(&mut t.chars().rev()) >= 2 {
        return true;
    }
    let total = t.chars().filter(|c| !c.is_whitespace()).count();
    let sep = t.chars().filter(|c| SEPARATOR_CHARS.contains(c)).count();
    total > 0 && sep * 2 >= total
}

fn digit_tokens(name: &str) -> Vec<&str> {
    let mut v: Vec<&str> = name
        .split(' ')
        .filter(|t| t.chars().any(|c| c.is_ascii_digit()))
        .collect();
    v.sort_unstable();
    v
}

pub fn normalize_name(raw: &str) -> String {
    let mut s: String = raw
        .chars()
        .filter(|c| !is_decorative(*c))
        .flat_map(|c| c.to_lowercase())
        .map(strip_diacritic)
        .collect();
    for tag in ["|fr|", "[fr]"] {
        s = s.replace(tag, " ");
    }
    let s = strip_prefix(s.trim_start()).replace('+', " plus ");
    let cleaned: String = s
        .chars()
        .map(|c| if c.is_alphanumeric() { c } else { ' ' })
        .collect();
    cleaned
        .split_whitespace()
        .filter(|t| !QUALITY_TOKENS.contains(t))
        .collect::<Vec<_>>()
        .join(" ")
}

#[derive(Deserialize, Debug, Clone)]
pub struct IptvChannel {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub alt_names: Vec<String>,
    pub country: Option<String>,
    pub closed: Option<String>,
}

#[derive(Deserialize, Debug, Clone)]
pub struct IptvLogo {
    pub channel: String,
    pub feed: Option<String>,
    #[serde(default)]
    pub in_use: bool,
    pub width: Option<f64>,
    pub height: Option<f64>,
    pub format: Option<String>,
    pub url: String,
}

struct Entry {
    name: String,
    len: usize,
    channel: usize,
}

struct ChannelInfo {
    priority: bool,
    open: bool,
    /// None when iptv-org has no usable logo: still answers exact hits (with "no logo").
    logo: Option<String>,
}

pub struct LogoIndex {
    channels: Vec<ChannelInfo>,
    entries: Vec<Entry>,
    exact: HashMap<String, Vec<usize>>,
    tokens: HashMap<String, Vec<usize>>,
}

fn best_logo(logos: &[&IptvLogo]) -> Option<String> {
    let usable = |l: &&&IptvLogo| l.in_use && l.feed.is_none();
    let fmt = |l: &IptvLogo, f: &[&str]| {
        l.format.as_deref().is_some_and(|x| f.iter().any(|y| x.eq_ignore_ascii_case(y)))
    };
    let area = |l: &IptvLogo| l.width.unwrap_or(0.0) * l.height.unwrap_or(0.0);
    let largest = |formats: &[&str]| {
        logos
            .iter()
            .filter(usable)
            .filter(|l| fmt(l, formats))
            .max_by(|a, b| area(a).total_cmp(&area(b)))
            .map(|l| l.url.clone())
    };
    largest(&["png", "svg"]).or_else(|| largest(&["jpeg", "jpg", "webp"]))
}

fn intersect_sorted(a: &[usize], b: &[usize]) -> Vec<usize> {
    let (mut i, mut j) = (0, 0);
    let mut out = Vec::new();
    while i < a.len() && j < b.len() {
        match a[i].cmp(&b[j]) {
            std::cmp::Ordering::Less => i += 1,
            std::cmp::Ordering::Greater => j += 1,
            std::cmp::Ordering::Equal => {
                out.push(a[i]);
                i += 1;
                j += 1;
            }
        }
    }
    out
}

impl LogoIndex {
    pub fn build(channels: Vec<IptvChannel>, logos: Vec<IptvLogo>) -> LogoIndex {
        let mut by_channel: HashMap<&str, Vec<&IptvLogo>> = HashMap::new();
        for l in &logos {
            by_channel.entry(l.channel.as_str()).or_default().push(l);
        }
        let mut infos = Vec::new();
        let mut entries: Vec<Entry> = Vec::new();
        let mut exact: HashMap<String, Vec<usize>> = HashMap::new();
        let mut tokens: HashMap<String, Vec<usize>> = HashMap::new();
        for ch in &channels {
            let logo = by_channel.get(ch.id.as_str()).and_then(|l| best_logo(l));
            let has_logo = logo.is_some();
            let ci = infos.len();
            infos.push(ChannelInfo {
                priority: ch
                    .country
                    .as_deref()
                    .is_some_and(|c| PRIORITY_COUNTRIES.contains(&c)),
                open: ch.closed.is_none(),
                logo,
            });
            let mut seen = HashSet::new();
            for raw in std::iter::once(&ch.name).chain(ch.alt_names.iter()) {
                let name = normalize_name(raw);
                if name.chars().count() < 2 || !seen.insert(name.clone()) {
                    continue;
                }
                let ei = entries.len();
                exact.entry(name.clone()).or_default().push(ei);
                // channels without a logo only answer exact hits, never fuzzy ones
                for t in name.split(' ').filter(|t| has_logo && t.chars().count() >= 2) {
                    let v = tokens.entry(t.to_string()).or_default();
                    if v.last() != Some(&ei) {
                        v.push(ei);
                    }
                }
                entries.push(Entry { len: name.chars().count(), name, channel: ci });
            }
        }
        LogoIndex { channels: infos, entries, exact, tokens }
    }

    pub fn find(&self, provider_name: &str) -> Option<String> {
        if is_separator(provider_name) {
            return None;
        }
        let q = normalize_name(provider_name);
        if q.chars().count() < 2 {
            return None;
        }
        if let Some(hits) = self.exact.get(&q) {
            // an exact name hit is final, even when none of its channels has a logo
            return self.pick(hits.iter().map(|&e| (e, 1.0)));
        }
        let q_digits = digit_tokens(&q);
        let mut lists: Vec<&Vec<usize>> = q
            .split(' ')
            .filter(|t| t.chars().count() >= 2)
            .filter_map(|t| self.tokens.get(t))
            .collect();
        lists.sort_by_key(|l| l.len());
        let rare = lists.iter().take_while(|l| l.len() <= MAX_POSTING).count();
        let intersection: Vec<usize>;
        let used: Vec<&[usize]> = if rare > 0 {
            lists[..rare].iter().map(|l| l.as_slice()).collect()
        } else if lists.len() >= 2 {
            // All tokens frequent: prefer entries sharing the two rarest tokens.
            intersection = intersect_sorted(lists[0], lists[1]);
            if intersection.is_empty() {
                vec![lists[0].as_slice()]
            } else {
                vec![intersection.as_slice()]
            }
        } else {
            lists.first().map(|l| l.as_slice()).into_iter().collect()
        };
        let qlen = q.chars().count();
        let mut seen = HashSet::new();
        let mut scored = Vec::new();
        let mut scored_calls = 0;
        for &e in used.into_iter().flatten() {
            let Entry { name, len: nlen, .. } = &self.entries[e];
            let nlen = *nlen;
            if qlen.abs_diff(nlen) > 4.max(qlen.max(nlen) * 2 / 5) {
                continue;
            }
            if !seen.insert(e) {
                continue;
            }
            if scored_calls == MAX_SCORED {
                break;
            }
            scored_calls += 1;
            let score = strsim::jaro_winkler(&q, name);
            if score >= FUZZY_THRESHOLD {
                if !q_digits.is_empty() {
                    let n_digits = digit_tokens(name);
                    if !n_digits.is_empty() && n_digits != q_digits {
                        continue;
                    }
                }
                scored.push((e, score));
            }
        }
        self.pick(scored.into_iter())
    }

    /// Best candidate: priority country, then not closed, then similarity.
    fn pick(&self, cands: impl Iterator<Item = (usize, f64)>) -> Option<String> {
        cands
            .map(|(e, s)| (&self.channels[self.entries[e].channel], s))
            .filter(|(c, _)| c.logo.is_some())
            .max_by(|(a, sa), (b, sb)| {
                (a.priority, a.open)
                    .cmp(&(b.priority, b.open))
                    .then(sa.total_cmp(sb))
            })
            .and_then(|(c, _)| c.logo.clone())
    }
}

/// Sets `channel.logo` for live channels: matched URL, or `""` when the index has no match.
/// Other media types and a missing index leave the channel untouched.
pub fn assign_logo(channel: &mut crate::types::Channel, index: Option<&LogoIndex>) {
    if channel.media_type != crate::media_type::LIVESTREAM {
        return;
    }
    if let Some(index) = index {
        channel.logo = Some(index.find(&channel.name).unwrap_or_default());
    }
}

const BACKFILL_BATCH: usize = 1000;

/// Assigns a logo (URL, or '' when unmatched) to every live channel never examined.
/// Writes in transactions of at most `BACKFILL_BATCH` rows. Returns rows processed.
pub fn backfill_on(conn: &mut rusqlite::Connection, index: &LogoIndex) -> anyhow::Result<usize> {
    let pending = crate::sql::live_channels_without_logo(conn)?;
    let mut done = 0;
    for chunk in pending.chunks(BACKFILL_BATCH) {
        let rows: Vec<(i64, String, String)> = chunk
            .iter()
            .map(|(id, name)| (*id, name.clone(), index.find(name).unwrap_or_default()))
            .collect();
        let tx = conn.transaction()?;
        crate::sql::set_logos(&tx, &rows)?;
        tx.commit()?;
        done += rows.len();
    }
    Ok(done)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Instant;

    fn ch(id: &str, name: &str, country: &str, closed: Option<&str>) -> IptvChannel {
        IptvChannel {
            id: id.into(),
            name: name.into(),
            alt_names: vec![],
            country: Some(country.into()),
            closed: closed.map(String::from),
        }
    }

    fn logo(channel: &str, feed: Option<&str>, url: &str) -> IptvLogo {
        IptvLogo {
            channel: channel.into(),
            feed: feed.map(String::from),
            in_use: true,
            width: Some(100.0),
            height: Some(100.0),
            format: Some("PNG".into()),
            url: url.into(),
        }
    }

    fn fixture() -> LogoIndex {
        let channels = vec![
            ch("CanalPlusFoot.fr", "Canal+ Foot", "FR", None),
            ch("CanalPlus.fr", "Canal+", "FR", None),
            ch("RMCSport1.fr", "RMC Sport 1", "FR", None),
            ch("TF1.fr", "TF1", "FR", None),
            ch("SportTV.pt", "Sport TV", "PT", None),
            ch("Sport.de", "Sport", "DE", None),
            ch("Sport.fr", "Sport", "FR", None),
            ch("TF1Old.fr", "TF1", "FR", Some("2020-01-01")),
        ];
        let logos = vec![
            logo("CanalPlusFoot.fr", None, "u/canalplusfoot"),
            logo("CanalPlus.fr", Some("feed1"), "u/canalplus-feed"),
            logo("CanalPlus.fr", None, "u/canalplus"),
            logo("RMCSport1.fr", None, "u/rmc1"),
            logo("TF1.fr", None, "u/tf1"),
            logo("SportTV.pt", None, "u/sporttv"),
            logo("Sport.de", None, "u/sport-de"),
            logo("Sport.fr", None, "u/sport-fr"),
            logo("TF1Old.fr", None, "u/tf1old"),
        ];
        LogoIndex::build(channels, logos)
    }

    fn live(name: &str, media_type: u8) -> crate::types::Channel {
        crate::types::Channel {
            id: None,
            name: name.into(),
            url: None,
            group: None,
            image: None,
            media_type,
            source_id: None,
            series_id: None,
            group_id: None,
            favorite: false,
            stream_id: None,
            tv_archive: None,
            season_id: None,
            episode_num: None,
            hidden: None,
            logo: None,
            ..Default::default()
        }
    }

    #[test]
    fn assign_logo_live_match() {
        let idx = fixture();
        let mut c = live("TF1", 0);
        assign_logo(&mut c, Some(&idx));
        assert_eq!(c.logo, Some("u/tf1".to_string()));
    }

    #[test]
    fn assign_logo_live_no_match_is_empty_string() {
        let idx = fixture();
        let mut c = live("Zzzzqqq Unknown Channel", 0);
        assign_logo(&mut c, Some(&idx));
        assert_eq!(c.logo, Some(String::new()));
    }

    #[test]
    fn assign_logo_ignores_non_live() {
        let idx = fixture();
        let mut c = live("TF1", 1);
        assign_logo(&mut c, Some(&idx));
        assert_eq!(c.logo, None);
    }

    #[test]
    fn assign_logo_without_index_is_none() {
        let mut c = live("TF1", 0);
        assign_logo(&mut c, None);
        assert_eq!(c.logo, None);
    }

    #[test]
    fn normalizes_provider_names() {
        assert_eq!(normalize_name("VIP: CANAL+ FOOT ᴿᴬᵂ"), "canal plus foot");
        assert_eq!(normalize_name("FR: RMC SPORT 1 HEVC"), "rmc sport 1");
        assert_eq!(normalize_name("CANAL+ ᴴᴰ"), "canal plus");
        assert_eq!(normalize_name("|FR| TF1 FHD"), "tf1");
        assert_eq!(normalize_name("ᴿᴬᵂ"), "");
        assert_eq!(normalize_name("LIGUE1+ ᴮᴱ 2 ᴿᴬᵂ"), "ligue1 plus 2");
        assert_eq!(normalize_name("Télé Ça"), "tele ca");
    }

    #[test]
    fn finds_exact_matches() {
        let idx = fixture();
        assert_eq!(idx.find("VIP: CANAL+ FOOT ᴿᴬᵂ").as_deref(), Some("u/canalplusfoot"));
        assert_eq!(idx.find("VIP: RMC SPORT 1 ᴴᴰ").as_deref(), Some("u/rmc1"));
        assert_eq!(idx.find("CANAL+ ᴴᴰ").as_deref(), Some("u/canalplus"));
    }

    #[test]
    fn ranks_priority_country_then_open() {
        let idx = fixture();
        assert_eq!(idx.find("SPORT").as_deref(), Some("u/sport-fr"));
        assert_eq!(idx.find("TF1 HD").as_deref(), Some("u/tf1"));
    }

    #[test]
    fn rejects_unknown_and_short_names() {
        let idx = fixture();
        assert_eq!(idx.find("24/7: TED LASSO"), None);
        assert_eq!(idx.find("X"), None);
    }

    #[test]
    fn finds_approximate_match() {
        assert_eq!(fixture().find("RMC SPORTS 1").as_deref(), Some("u/rmc1"));
    }

    #[test]
    fn lookups_stay_fast_with_frequent_tokens() {
        let channels: Vec<_> = (0..12_000)
            .map(|i| ch(&format!("c{i}"), &format!("Tv Zone{} Show{}", i, i % 97), "FR", None))
            .collect();
        let logos: Vec<_> = (0..12_000).map(|i| logo(&format!("c{i}"), None, "u")).collect();
        let idx = LogoIndex::build(channels, logos);
        let start = Instant::now();
        for i in 0..10_000 {
            let _ = idx.find(&format!("VIP: TV Zone{} Shows{} HD", i, i % 97));
            if i % 100 == 0 {
                let _ = idx.find("TV");
            }
        }
        assert!(start.elapsed().as_secs_f64() < 2.0, "took {:?}", start.elapsed());
    }

    #[test]
    fn fuzzy_scans_whole_frequent_posting_list() {
        let mut channels: Vec<_> = (0..999)
            .map(|i| ch(&format!("f{i}"), &format!("Canal Plus {}{i}", "filler".repeat(5)), "FR", None))
            .collect();
        channels.push(ch("target", "Canal Plus Sport", "FR", None));
        let logos: Vec<_> = channels
            .iter()
            .map(|c| logo(&c.id, None, if c.id == "target" { "u/target" } else { "u/f" }))
            .collect();
        let idx = LogoIndex::build(channels, logos);
        assert_eq!(idx.find("CANAL PLUS SPORTS").as_deref(), Some("u/target"));
    }

    #[test]
    fn strips_combining_marks_and_fr_tag() {
        assert_eq!(normalize_name("Cafe\u{301} [FR] Tele\u{300}"), "cafe tele");
        assert_eq!(normalize_name("[fr] TF1"), "tf1");
    }

    #[test]
    fn fuzzy_prefers_priority_country() {
        let idx = LogoIndex::build(
            vec![ch("a.de", "Eurosport Max", "DE", None), ch("a.fr", "Eurosport Max", "FR", None)],
            vec![logo("a.de", None, "u/de"), logo("a.fr", None, "u/fr")],
        );
        assert_eq!(idx.find("Eurosport Maxx").as_deref(), Some("u/fr"));
    }

    #[test]
    fn skips_unusable_logos() {
        let mut unused = logo("a", None, "u/unused");
        unused.in_use = false;
        let mut gif = logo("a", None, "u/gif");
        gif.format = Some("GIF".into());
        gif.width = Some(9999.0);
        let idx = LogoIndex::build(
            vec![ch("a", "Alpha", "FR", None), ch("b", "Beta", "FR", None)],
            vec![unused, gif, logo("b", None, "u/b")],
        );
        assert_eq!(idx.find("Alpha"), None);
        assert_eq!(idx.find("Beta").as_deref(), Some("u/b"));
    }

    #[test]
    fn separator_rows_never_match() {
        let idx = LogoIndex::build(
            vec![
                ch("fr", "France 5", "FR", None),
                ch("sp", "Sports", "FR", None),
                ch("cp", "Canal+", "FR", None),
                ch("tf1", "TF1", "FR", None),
            ],
            vec![
                logo("fr", None, "u/fr5"),
                logo("sp", None, "u/sports"),
                logo("cp", None, "u/cp"),
                logo("tf1", None, "u/tf1"),
            ],
        );
        assert_eq!(idx.find("##### FRANCE #####"), None);
        assert_eq!(idx.find("======= SPORTS ======="), None);
        assert_eq!(idx.find("--- CANAL+ ---"), None);
        assert_eq!(idx.find("######## MUSIC FR ########"), None);
        assert_eq!(idx.find("★★ TF1"), None);
        assert_eq!(idx.find("FR: TF1").as_deref(), Some("u/tf1"));
        assert_eq!(idx.find("Canal+ - HD").as_deref(), Some("u/cp"));
    }

    #[test]
    fn fuzzy_does_not_cross_channel_numbers() {
        let idx = LogoIndex::build(
            vec![
                ch("c14", "CCTV-14", "CN", None),
                ch("e4", "ESPN 4", "US", None),
                ch("sp7", "Sky Sport Austria 7", "AT", None),
                ch("sp", "Eurosport Max", "AT", None),
            ],
            vec![
                logo("c14", None, "u/cctv14"),
                logo("e4", None, "u/espn4"),
                logo("sp7", None, "u/sky7"),
                logo("sp", None, "u/euro"),
            ],
        );
        assert_eq!(idx.find("cctv 4"), None);
        assert_eq!(idx.find("espn plus 1"), None);
        assert_eq!(idx.find("sky sport austria 6"), None);
        // digits on one side only is still allowed
        assert_eq!(idx.find("Eurosport Maxx 2").as_deref(), Some("u/euro"));
    }

    #[test]
    fn jpeg_is_accepted_only_without_png_or_svg() {
        let mut jpeg = logo("a", None, "u/jpeg");
        jpeg.format = Some("JPEG".into());
        jpeg.width = Some(9999.0);
        let mut webp = logo("c", None, "u/webp");
        webp.format = Some("webp".into());
        let idx = LogoIndex::build(
            vec![ch("a", "Alpha", "FR", None), ch("b", "Beta", "FR", None), ch("c", "Gamma", "FR", None)],
            vec![jpeg.clone(), logo("a", None, "u/a-png"), webp, {
                let mut j = jpeg;
                j.channel = "b".into();
                j.url = "u/b-jpeg".into();
                j
            }],
        );
        assert_eq!(idx.find("Alpha").as_deref(), Some("u/a-png"));
        assert_eq!(idx.find("Beta").as_deref(), Some("u/b-jpeg"));
        assert_eq!(idx.find("Gamma").as_deref(), Some("u/webp"));
    }

    #[test]
    fn exact_hit_without_logo_does_not_fall_back_to_fuzzy() {
        let idx = LogoIndex::build(
            vec![ch("m6", "M6 Music", "FR", None), ch("my", "My Music", "AL", None)],
            vec![logo("my", None, "u/my")],
        );
        assert_eq!(idx.find("M6 Music"), None);
        // another exact channel with a logo still wins
        let idx = LogoIndex::build(
            vec![ch("a", "Alpha", "FR", None), ch("b", "Alpha", "DE", None)],
            vec![logo("b", None, "u/b")],
        );
        assert_eq!(idx.find("Alpha").as_deref(), Some("u/b"));
    }

    #[test]
    fn strips_more_decorations() {
        assert_eq!(normalize_name("VIP: CANAL+ ⱽᴵᴾ"), "canal plus");
        assert_eq!(normalize_name("CANAL+ ʜᴅ"), "canal plus");
        assert_eq!(normalize_name("SP⚽RTS"), "sp rts");
    }

    #[test]
    #[ignore]
    fn real_iptv_org_data() {
        let (Ok(c), Ok(l)) = (std::fs::read("/tmp/ch.json"), std::fs::read("/tmp/logos.json")) else {
            eprintln!("skipped: /tmp/ch.json or /tmp/logos.json missing");
            return;
        };
        let idx = LogoIndex::build(
            serde_json::from_slice(&c).unwrap(),
            serde_json::from_slice(&l).unwrap(),
        );
        assert_eq!(
            idx.find("VIP: CANAL+ FOOT ᴿᴬᵂ").as_deref(),
            Some("https://upload.wikimedia.org/wikipedia/commons/e/eb/Canal%2BFoot.png")
        );
        assert_eq!(
            idx.find("FR: RMC SPORT 1 HEVC").as_deref(),
            Some("https://i.imgur.com/NsFTG7u.png")
        );
        assert_eq!(idx.find("##### FRANCE #####"), None);
        assert_eq!(idx.find("CANAL+ CINEMA").as_deref(), Some("https://i.imgur.com/fvPoNEa.jpeg"));
        assert_eq!(idx.find("M6 Music"), None);
    }

    #[test]
    fn backfill_on_updates_only_unexamined_live_rows() {
        let mut conn = rusqlite::Connection::open_in_memory().unwrap();
        crate::sql::create_structure_on(&conn).unwrap();
        crate::sql::migrations().to_latest(&mut conn).unwrap();
        for (name, mt, logo) in [
            ("TF1", 0, None),
            ("Zzzqxv Unknown", 0, None),
            ("TF1", 1, None),
            ("TF1", 0, Some("x")),
        ] {
            conn.execute(
                "INSERT INTO channels (name, url, media_type, logo) VALUES (?1, 'http://x', ?2, ?3)",
                rusqlite::params![name, mt, logo],
            )
            .unwrap();
        }
        let idx = fixture();
        assert_eq!(backfill_on(&mut conn, &idx).unwrap(), 2);
        let get = |id: i64| -> Option<String> {
            conn.query_row("SELECT logo FROM channels WHERE id = ?1", [id], |r| r.get(0))
                .unwrap()
        };
        assert_eq!(get(1), Some("u/tf1".to_string()));
        assert_eq!(get(2), Some(String::new()));
        assert_eq!(get(3), None);
        assert_eq!(get(4), Some("x".to_string()));
        assert_eq!(backfill_on(&mut conn, &idx).unwrap(), 0);
    }

    #[test]
    fn set_logos_ignores_stale_rows() {
        let mut conn = rusqlite::Connection::open_in_memory().unwrap();
        crate::sql::create_structure_on(&conn).unwrap();
        crate::sql::migrations().to_latest(&mut conn).unwrap();
        for name in ["TF1", "Canal+"] {
            conn.execute(
                "INSERT INTO channels (name, url, media_type) VALUES (?1, 'http://x', 0)",
                [name],
            )
            .unwrap();
        }
        let pending = crate::sql::live_channels_without_logo(&conn).unwrap();
        assert_eq!(pending.len(), 2);
        // Between read and write: row 1 is replaced by another channel, row 2 gets a logo.
        conn.execute("UPDATE channels SET name = 'Other' WHERE id = 1", []).unwrap();
        conn.execute("UPDATE channels SET logo = 'fresh' WHERE id = 2", []).unwrap();
        let rows: Vec<(i64, String, String)> =
            pending.into_iter().map(|(i, n)| (i, n, "stale".into())).collect();
        let tx = conn.transaction().unwrap();
        crate::sql::set_logos(&tx, &rows).unwrap();
        tx.commit().unwrap();
        let get = |id: i64| -> Option<String> {
            conn.query_row("SELECT logo FROM channels WHERE id = ?1", [id], |r| r.get(0))
                .unwrap()
        };
        assert_eq!(get(1), None);
        assert_eq!(get(2), Some("fresh".to_string()));
    }
}
