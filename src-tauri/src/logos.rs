//! Provider channel name cleaning and iptv-org logo index.

use serde::Deserialize;
use std::collections::{HashMap, HashSet};

const QUALITY_TOKENS: &[&str] = &[
    "hd", "fhd", "uhd", "sd", "4k", "8k", "hevc", "h265", "h264", "raw", "vip", "backup", "multi",
    "50fps", "60fps",
];
const PRIORITY_COUNTRIES: &[&str] = &["FR", "BE", "CH", "LU", "MC", "CA"];
const FUZZY_THRESHOLD: f64 = 0.88;

fn is_decorative(c: char) -> bool {
    matches!(c as u32, 0x1D00..=0x1DBF | 0x2070..=0x209F | 0x02B0..=0x02FF)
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
    channel: usize,
}

struct ChannelInfo {
    priority: bool,
    open: bool,
    logo: String,
}

pub struct LogoIndex {
    channels: Vec<ChannelInfo>,
    entries: Vec<Entry>,
    exact: HashMap<String, Vec<usize>>,
    tokens: HashMap<String, Vec<usize>>,
}

fn best_logo(logos: &[&IptvLogo]) -> Option<String> {
    logos
        .iter()
        .filter(|l| {
            l.in_use
                && l.feed.is_none()
                && l.format
                    .as_deref()
                    .is_some_and(|f| f.eq_ignore_ascii_case("png") || f.eq_ignore_ascii_case("svg"))
        })
        .max_by(|a, b| {
            let area = |l: &IptvLogo| l.width.unwrap_or(0.0) * l.height.unwrap_or(0.0);
            area(a).total_cmp(&area(b))
        })
        .map(|l| l.url.clone())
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
            let Some(logo) = by_channel.get(ch.id.as_str()).and_then(|l| best_logo(l)) else {
                continue;
            };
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
                for t in name.split(' ').filter(|t| t.chars().count() >= 2) {
                    let v = tokens.entry(t.to_string()).or_default();
                    if v.last() != Some(&ei) {
                        v.push(ei);
                    }
                }
                entries.push(Entry { name, channel: ci });
            }
        }
        LogoIndex { channels: infos, entries, exact, tokens }
    }

    pub fn find(&self, provider_name: &str) -> Option<String> {
        let q = normalize_name(provider_name);
        if q.chars().count() < 2 {
            return None;
        }
        if let Some(hits) = self.exact.get(&q) {
            return self.pick(hits.iter().map(|&e| (e, 1.0)));
        }
        let mut seen = HashSet::new();
        let mut scored = Vec::new();
        for t in q.split(' ').filter(|t| t.chars().count() >= 2) {
            for &e in self.tokens.get(t).into_iter().flatten() {
                if seen.insert(e) {
                    let score = strsim::jaro_winkler(&q, &self.entries[e].name);
                    if score >= FUZZY_THRESHOLD {
                        scored.push((e, score));
                    }
                }
            }
        }
        self.pick(scored.into_iter())
    }

    /// Best candidate: priority country, then not closed, then similarity.
    fn pick(&self, cands: impl Iterator<Item = (usize, f64)>) -> Option<String> {
        cands
            .map(|(e, s)| (&self.channels[self.entries[e].channel], s))
            .max_by(|(a, sa), (b, sb)| {
                (a.priority, a.open)
                    .cmp(&(b.priority, b.open))
                    .then(sa.total_cmp(sb))
            })
            .map(|(c, _)| c.logo.clone())
    }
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
    fn lookups_stay_fast_on_large_index() {
        let channels: Vec<_> = (0..5000)
            .map(|i| ch(&format!("c{i}"), &format!("Chaine{i} Sport{}", i % 50), "FR", None))
            .collect();
        let logos: Vec<_> = (0..5000).map(|i| logo(&format!("c{i}"), None, "u")).collect();
        let idx = LogoIndex::build(channels, logos);
        let start = Instant::now();
        for i in 0..10_000 {
            let _ = idx.find(&format!("VIP: Chaine{} Sport{} HD", i % 7000, i % 50));
        }
        assert!(start.elapsed().as_secs_f64() < 2.0, "took {:?}", start.elapsed());
    }
}
