//! Version heuristics: providers publish the same movie or series several times, with the
//! language and quality hidden in the name (`Ted Lasso_fr`, `FR -4K Dune - 2021-4k`) or in the
//! category prefix. These pure functions turn that into a language label, a 4K flag and a clean
//! title.

use std::sync::LazyLock;

use regex::Regex;

use crate::country::country_code;

const FRANCOPHONE: [&str; 4] = ["FR", "BE", "CH", "CA"];
const PLATFORMS: [&str; 3] = ["hbo", "osn", "nf"];
const QUALITY_TOKENS: [&str; 4] = ["4k", "4kl", "uhd", "ᵁᴴᴰ"];
const SUBTITLE_MARKERS: [&str; 4] = ["sub", "vostfr", "vost", "vose"];
/// Category codes that name a quality or an offer, not a language
const NOT_LANGUAGES: [&str; 8] = ["4K", "UHD", "HD", "FHD", "VIP", "3D", "PPV", "EX"];
/// Language codes that are also English words ("Break-In", "Kill-It")
const AMBIGUOUS_LANGUAGES: [&str; 2] = ["in", "it"];
/// Bare multi-audio marker (`(2018) multi`, `-MULTI`), labelled MULTI
const MULTI: &str = "multi";
/// Name markers read as a language. Deliberately a closed list: "Spider-Man" or "Plug-ins"
/// must not turn into a language.
const LANGUAGES: [&str; 33] = [
    "fr", "vf", "vff", "french", "en", "eng", "esp", "es", "de", "it", "pl", "tr", "ar", "pt",
    "nl", "ru", "in", "gr", "ro", "sv", "fi", "hu", "cz", "sk", "bg", "hr", "sr", "sl", "jp",
    "ko", "zh", "fa", "ur",
];

fn is_language(marker: &str) -> bool {
    LANGUAGES.contains(&marker)
}

fn is_uhd_token(token: &str) -> bool {
    QUALITY_TOKENS.contains(&token.to_lowercase().as_str())
}

/// Runs of alphanumeric characters, as (start, end) char indexes
fn word_runs(chars: &[char]) -> Vec<(usize, usize)> {
    let mut runs = Vec::new();
    let mut start = None;
    for (i, c) in chars.iter().enumerate() {
        match (c.is_alphanumeric(), start) {
            (true, None) => start = Some(i),
            (false, Some(s)) => {
                runs.push((s, i));
                start = None;
            }
            _ => {}
        }
    }
    if let Some(s) = start {
        runs.push((s, chars.len()));
    }
    runs
}

pub fn is_uhd(name: &str) -> bool {
    let chars: Vec<char> = name.chars().collect();
    word_runs(&chars)
        .into_iter()
        .any(|(s, e)| is_uhd_token(&chars[s..e].iter().collect::<String>()))
}

fn collapse_spaces(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn remove_quality(name: &str) -> String {
    let chars: Vec<char> = name.chars().collect();
    let mut drop = vec![false; chars.len()];
    for (s, e) in word_runs(&chars) {
        if is_uhd_token(&chars[s..e].iter().collect::<String>()) {
            drop[s..e].iter_mut().for_each(|d| *d = true);
        }
    }
    let kept: String = chars
        .iter()
        .zip(&drop)
        .filter(|(_, d)| !**d)
        .map(|(c, _)| *c)
        .collect();
    collapse_spaces(&kept.replace("( )", "").replace("()", ""))
}

/// A leading tag, its first code captured: `FR - `, `D+ - `, `AR-SUBS - `, or what is left of
/// `4K-FR-HDR - ` once the quality is removed. There the dash in front tells it is a tag, so more
/// codes and separators are taken.
static TAG_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(concat!(
        r"^(?:",
        r"-\s*([A-Z][A-Z0-9+]{1,4})(?:-[A-Z][A-Z0-9+]{1,4})*(?:\s+[-.:]\s*|[-.:]\s+)",
        r"|([A-Z]{2,3}|[A-Z]{1,4}\+)(?:-[A-Z][A-Z0-9+]{1,4})*\s+-(?:\s+|$)",
        r")",
    ))
    .unwrap()
});

/// Strips leading tags (language, platform or any other code). Returns the rest and the first
/// language code met, lowercased.
fn strip_prefixes(name: &str) -> (String, Option<String>) {
    let mut s = name;
    let mut lang = None;
    while let Some(c) = TAG_RE.captures(s) {
        let code = c.get(1).or(c.get(2)).unwrap().as_str().to_lowercase();
        // Platforms and unknown codes (SE, NRC, ALB...) are stripped but never read as a language
        if !PLATFORMS.contains(&code.as_str()) && is_language(&code) {
            lang.get_or_insert(code);
        }
        s = &s[c.get(0).unwrap().end()..];
    }
    (s.to_string(), lang)
}

fn ends_with_ci(s: &str, pattern: &str) -> bool {
    let mut it = s.chars().rev();
    pattern.chars().rev().all(|p| {
        it.next()
            .is_some_and(|c| c.to_lowercase().eq(p.to_lowercase()))
    })
}

/// Strips trailing language, subtitle, multi-subtitle and multi-audio markers. Returns the rest
/// and the language code met, lowercased (`multi` only when no language code is there).
fn strip_suffixes(name: &str) -> (String, Option<String>) {
    let mut s = name.to_string();
    let mut lang = None;
    loop {
        s.truncate(s.trim_end_matches([' ', '-', '_', '.', '|']).len());
        if let Some(p) = ["multi-s", "multisub", "multi sub"]
            .iter()
            .find(|p| ends_with_ci(&s, p))
        {
            s.truncate(s.len() - p.len());
            continue;
        }
        let run_len = s
            .chars()
            .rev()
            .take_while(|c| c.is_ascii_alphabetic())
            .count();
        if run_len == 0 {
            break;
        }
        let before = &s[..s.len() - run_len];
        let run = &s[s.len() - run_len..];
        let marker = run.to_lowercase();
        let is_sub = SUBTITLE_MARKERS.contains(&marker.as_str());
        let is_multi = marker == MULTI;
        if !is_sub && !is_multi && !is_language(&marker) {
            break;
        }
        let sep_ok = match before.chars().last() {
            // "in" / "it" in lowercase ("Bridgerton-it", "Dune_it") or in capitals right after
            // a parenthesized year ("Zero Day (2025)-IT"), never "Break-In" or "Kill-It"
            Some('_' | '-' | '.') if AMBIGUOUS_LANGUAGES.contains(&marker.as_str()) => {
                run.chars().all(|c| c.is_ascii_lowercase())
                    || (run.chars().all(|c| c.is_ascii_uppercase())
                        && before.trim_end_matches(['-', '_', '.', ' ']).ends_with(')'))
            }
            Some('_' | '-' | '.') => true,
            // A bare space is only a separator for subtitle and multi markers or, in capitals,
            // right after a parenthesized year ("Ted Lasso (2020) DE")
            Some(c) if c.is_whitespace() => {
                is_sub
                    || is_multi
                    || (before.trim_end().ends_with(')')
                        && run.chars().all(|c| c.is_ascii_uppercase()))
            }
            _ => false,
        };
        if !sep_ok {
            break;
        }
        if is_multi {
            lang.get_or_insert(marker);
        } else if !is_sub {
            lang = Some(marker);
        }
        s.truncate(before.len());
    }
    (s, lang)
}

/// Title without prefixes and suffixes (year not yet parenthesized), and the language marker
fn analyze(name: &str) -> (String, Option<String>) {
    let cleaned = remove_quality(name);
    let (without_prefix, prefix_lang) = strip_prefixes(&cleaned);
    // `4K-Superboys`: the dash went with the quality, unless the name itself starts with one
    let without_prefix = if name.trim_start().starts_with('-') {
        without_prefix.as_str()
    } else {
        without_prefix.trim_start_matches(['-', ' '])
    };
    let (title, suffix_lang) = strip_suffixes(without_prefix);
    (collapse_spaces(&title), suffix_lang.or(prefix_lang))
}

/// ` - 2021` and ` | 2021` at the end become ` (2021)`
fn parenthesize_year(title: &str) -> String {
    let chars: Vec<char> = title.chars().collect();
    let n = chars.len();
    if n > 7
        && chars[n - 4..].iter().all(|c| c.is_ascii_digit())
        && chars[n - 5] == ' '
        && matches!(chars[n - 6], '-' | '|')
        && chars[n - 7] == ' '
    {
        let head: String = chars[..n - 7].iter().collect();
        let year: String = chars[n - 4..].iter().collect();
        return format!("{} ({year})", head.trim_end());
    }
    title.to_string()
}

pub fn clean_title(name: &str) -> String {
    let (title, _) = analyze(name);
    if title.is_empty() {
        return name.trim().to_string();
    }
    // "Dune ( 2021)" -> "Dune (2021)"
    parenthesize_year(&title.replace("( ", "(").replace(" )", ")"))
}

/// Whole-word match (the next letter must not continue the word) in a lowercase name
fn contains_bounded(lower: &str, marker: &str) -> bool {
    lower.match_indices(marker).any(|(i, _)| {
        !lower[i + marker.len()..]
            .chars()
            .next()
            .is_some_and(|c| c.is_alphabetic())
    })
}

fn marker_label(marker: &str) -> String {
    match marker {
        "fr" | "vf" | "vff" | "french" => "VF".to_string(),
        "en" | "eng" => "VO EN".to_string(),
        "esp" => "ES".to_string(),
        other => other.to_uppercase(),
    }
}

fn is_multi_category(category: &str) -> bool {
    category
        .trim_start()
        .trim_start_matches(['|', '┃', '['])
        .to_lowercase()
        .starts_with("multi")
}

pub fn lang_label(name: &str, category: Option<&str>) -> String {
    let lower = name.to_lowercase();
    let code = category
        .and_then(country_code)
        .filter(|c| !NOT_LANGUAGES.contains(&c.as_str()));

    if lower.contains("vostfr") || contains_bounded(&lower, "vost") {
        return "VOSTFR".to_string();
    }
    if lower.contains("multi-s")
        || lower.contains("multisub")
        || lower.contains("multi sub")
        || category.is_some_and(is_multi_category)
    {
        return "MULTI-ST".to_string();
    }
    if lower.contains("_sub")
        || lower.contains("-sub")
        || contains_bounded(&lower, " sub")
        || contains_bounded(&lower, "vose")
    {
        return match code {
            Some(c) if FRANCOPHONE.contains(&c.as_str()) => "VOSTFR".to_string(),
            Some(c) => format!("VOST {c}"),
            None => "VOST".to_string(),
        };
    }
    if let (_, Some(marker)) = analyze(name) {
        return marker_label(&marker);
    }
    match code {
        Some(c) if FRANCOPHONE.contains(&c.as_str()) => "VF".to_string(),
        Some(c) if matches!(c.as_str(), "EN" | "UK" | "US") => "VO EN".to_string(),
        Some(c) => c,
        None => "?".to_string(),
    }
}

pub fn preferred_labels(preferred: &str) -> &'static [&'static str] {
    match preferred {
        "VF" => &["VF"],
        "VO" => &["VOSTFR", "MULTI-ST", "VO EN"],
        _ => &[],
    }
}

pub fn satisfies(preferred: &str, label: &str) -> bool {
    preferred_labels(preferred).contains(&label)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lang_label_matches_spec_table() {
        let cases: [(&str, Option<&str>, &str); 24] = [
            ("Ted Lasso_fr", Some("|FR| ✪ FRANCAISE"), "VF"),
            ("Ted Lasso-fr", Some("|FR| ✪ FRANCAISE"), "VF"),
            ("Ted Lasso.-fr", Some("|FR| ✪ FRANCAISE"), "VF"),
            ("Ted Lasso 4k (2020) FR", Some("|FR| ✪ FRANCAISE"), "VF"),
            ("Ted Lasso_eng", Some("|EN| ✪ APPLE TV+"), "VO EN"),
            ("Ted Lasso-eng", Some("|EN| ✪ APPLE TV+"), "VO EN"),
            (
                "Ted Lasso (2020) Multi-s",
                Some("|MULTI| ✪ ENGLISH MULTISUB"),
                "MULTI-ST",
            ),
            ("Ted Lasso_sub", Some("|AR| ✪ مسلسلات مترجمه"), "VOST AR"),
            ("Ted Lasso_esp", Some("|ES| ✪ ESPAÑOLAS"), "ES"),
            ("Ted Lasso (2020) DE", Some("|DE| ✪ IMDB TOP 50"), "DE"),
            (
                "IN - Ted Lasso (2020) IN",
                Some("|IN| ✪ INDIAN DAILY SOAP"),
                "IN",
            ),
            ("Ted Lasso (2020)", Some("|GR| ✪ GREECE SUB"), "GR"),
            ("AR - AR - Dune  (2021)_sub", Some("|AR| x"), "VOST AR"),
            ("EN -4k Dune - 2021", Some("x"), "VO EN"),
            ("HBO - Dune - 2021", Some("Films"), "?"),
            ("Dune vostfr", Some("|FR| x"), "VOSTFR"),
            ("Dune_eng", Some("|FR| x"), "VO EN"),
            ("Dune", Some("|CA| x"), "VF"),
            ("Dune", Some("|US| x"), "VO EN"),
            ("Dune", None, "?"),
            ("NF - Dune", Some("Films"), "?"),
            // R2: generic subtitle marker in a francophone category
            ("Dune_sub", Some("|FR| x"), "VOSTFR"),
            ("Dune_sub", Some("|BE| x"), "VOSTFR"),
            ("Dune_sub", None, "VOST"),
        ];
        for (name, category, expected) in cases {
            assert_eq!(lang_label(name, category), expected, "{name} / {category:?}");
        }
    }

    #[test]
    fn lang_label_does_not_misread_titles() {
        assert_eq!(lang_label("Spider-Man", None), "?");
        assert_eq!(lang_label("Mad Max", None), "?");
        assert_eq!(lang_label("Subway", None), "?");
        assert_eq!(lang_label("Vostok", None), "?");
        // hyphenated English words are not language suffixes
        for name in ["Break-In", "Check-In", "Lock-In", "Drive-In", "Plug-In", "Kill-It"] {
            assert_eq!(lang_label(name, None), "?", "{name}");
        }
        assert_eq!(lang_label("Dune_it", None), "IT");
        assert_eq!(lang_label("Dune.-in", None), "IN");
        // real Italian series forms keep their label
        assert_eq!(lang_label("Bridgerton-it", None), "IT");
        assert_eq!(lang_label("Zero Day (2025)-IT", None), "IT");
        assert_eq!(lang_label("Nobody Wants This (2024) IT", None), "IT");
    }

    #[test]
    fn lang_label_unknown_prefixes_are_not_languages() {
        for name in ["SE - Dune", "NRC - Dune", "ALB - Dune", "IR - Dune"] {
            assert_eq!(lang_label(name, None), "?", "{name}");
        }
        assert_eq!(lang_label("NRC - IT - Dune", None), "IT");
        // The first of several codes only: `SO-EN` is not in English
        assert_eq!(lang_label("4K-FR-HDR - Dune", None), "VF");
        assert_eq!(lang_label("SO-EN - Dune", None), "?");
    }

    #[test]
    fn lang_label_ignores_non_language_categories() {
        for code in ["4K", "UHD", "HD", "FHD", "VIP", "3D", "PPV", "EX"] {
            let category = format!("|{code}| ✪ X");
            assert_eq!(lang_label("Dune", Some(&category)), "?", "{category}");
            assert_eq!(lang_label("Dune_sub", Some(&category)), "VOST", "{category}");
        }
        assert_eq!(lang_label("Dune", Some("|4K| ✪ UHD 3840P")), "?");
        assert_eq!(lang_label("Dune_fr", Some("|4K| ✪ UHD 3840P")), "VF");
    }

    #[test]
    fn lang_label_bare_multi() {
        for name in [
            "Chilling Adventures of Sabrina (2018) multi",
            "All of Us Are Dead (2022) -MULTI",
            "Say Nothing (2024)-Multi",
            "Narcos: Mexico (2018)_multi",
            "FR - Verity - 2026 MULTI",
        ] {
            assert_eq!(lang_label(name, None), "MULTI", "{name}");
        }
        assert!(!satisfies("VO", "MULTI"));
        assert!(!satisfies("VF", "MULTI"));
        assert_eq!(lang_label("Ted Lasso (2020) Multi-sub", None), "MULTI-ST");
        assert_eq!(lang_label("The Terminal List MULTI-fr", None), "VF");
    }

    #[test]
    fn uhd_markers() {
        for name in [
            "FR -4K Dune - 2021-4k",
            "FR -uhd Dune | 2021",
            "FR -4KL Dune",
            "IT -uhd 65 (ᵁᴴᴰ)",
            "Ted Lasso 4k (2020) FR",
        ] {
            assert!(is_uhd(name), "{name}");
        }
        assert!(!is_uhd("Ted Lasso_fr"));
        assert!(!is_uhd("Dune 1984"));
    }

    #[test]
    fn clean_title_strips_versions() {
        let cases = [
            ("Ted Lasso_fr", "Ted Lasso"),
            ("Ted Lasso-fr", "Ted Lasso"),
            ("Ted Lasso.-fr", "Ted Lasso"),
            ("Ted Lasso_eng", "Ted Lasso"),
            ("Ted Lasso_sub", "Ted Lasso"),
            ("Ted Lasso 4k (2020) FR", "Ted Lasso (2020)"),
            ("Ted Lasso (2020) Multi-s", "Ted Lasso (2020)"),
            ("IN - Ted Lasso (2020) IN", "Ted Lasso (2020)"),
            ("FR -4K Dune - 2021-4k", "Dune (2021)"),
            ("FR -uhd Dune | 2021", "Dune (2021)"),
            ("AR - AR - Dune  (2021)_sub", "Dune (2021)"),
            ("HBO - Dune - 2021", "Dune (2021)"),
            ("IT -uhd 65 (ᵁᴴᴰ)", "65"),
            ("Dune: Part Two", "Dune: Part Two"),
            ("FR - ", "FR -"),
            ("SE - Dune", "Dune"),
            ("NRC - Dune", "Dune"),
            ("ALB - Dune", "Dune"),
            ("IR - Dune", "Dune"),
            ("Break-In", "Break-In"),
            ("Check-In", "Check-In"),
            ("Lock-In", "Lock-In"),
            ("Drive-In", "Drive-In"),
            ("Plug-In", "Plug-In"),
            ("Kill-It", "Kill-It"),
            ("Dune_it", "Dune"),
            ("Bridgerton-it", "Bridgerton"),
            ("Zero Day (2025)-IT", "Zero Day (2025)"),
            ("Chilling Adventures of Sabrina (2018) multi", "Chilling Adventures of Sabrina (2018)"),
            ("All of Us Are Dead (2022) -MULTI", "All of Us Are Dead (2022)"),
            ("Say Nothing (2024)-Multi", "Say Nothing (2024)"),
            ("Titans_multi", "Titans"),
            ("FR - Verity - 2026 MULTI", "Verity (2026)"),
            ("The Terminal List MULTI-fr", "The Terminal List"),
            ("Ted Lasso (2020) Multi-sub", "Ted Lasso (2020)"),
            ("Dune ( 2021)", "Dune (2021)"),
            ("FR -4K A Quiet Place Part II ( 2021)", "A Quiet Place Part II (2021)"),
            // The quality leads, glued to the tag
            ("4K-FR - Dexter: Resurrection (2025)", "Dexter: Resurrection (2025)"),
            ("4K-FR-HDR - Dune (2021)", "Dune (2021)"),
            ("4K-FR-HDR -Dune (2021)", "Dune (2021)"),
            ("4K -SC- Dune (2021)", "Dune (2021)"),
            ("4K-FR . Dune (2021)", "Dune (2021)"),
            ("4K-AR: Dune (2021)", "Dune (2021)"),
            ("4K-D+ - Dune (2021)", "Dune (2021)"),
            ("SC - 4K-Dune (2021)", "Dune (2021)"),
            ("4K-FR - 2012 (2009)", "2012 (2009)"),
            // Several codes, or one with a plus
            ("AR-SUBS - Dune (2021)", "Dune (2021)"),
            ("D+ - Dune (2021)", "Dune (2021)"),
            // Titles, not tags
            ("-30- (1959)", "-30- (1959)"),
            ("WALL-E - 2008", "WALL-E (2008)"),
            ("X-MEN - Apocalypse", "X-MEN - Apocalypse"),
            ("LOST - Pilot", "LOST - Pilot"),
        ];
        for (name, expected) in cases {
            assert_eq!(clean_title(name), expected, "{name}");
        }
    }

    #[test]
    fn preference() {
        for label in ["VOSTFR", "MULTI-ST", "VO EN"] {
            assert!(satisfies("VO", label), "{label}");
        }
        assert!(satisfies("VF", "VF"));
        assert!(!satisfies("VO", "VF"));
        assert!(!satisfies("VO", "VOST AR"));
        assert!(!satisfies("VF", "VO EN"));
        assert!(!satisfies("", "VF"));
        assert_eq!(preferred_labels("VF"), ["VF"]);
        assert!(preferred_labels("").is_empty());
    }

    /// Trend check on the provider catalogue (no categories available, name markers only).
    /// OTV_SERIES / OTV_VOD point at the raw `get_series` / `get_vod_streams` JSON lists.
    #[test]
    #[ignore]
    fn real_lists_labels() {
        use std::collections::HashMap;
        for (var, id_key, examples) in [("OTV_SERIES", "series_id", 97546_i64), ("OTV_VOD", "stream_id", 438631)] {
            let Ok(path) = std::env::var(var) else {
                println!("{var} not set, skipped");
                continue;
            };
            let list: Vec<serde_json::Value> =
                serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
            let mut labels: HashMap<String, usize> = HashMap::new();
            let mut unknown: HashMap<String, usize> = HashMap::new();
            let mut uhd = 0;
            let mut shown = 0;
            for entry in &list {
                let name = entry["name"].as_str().unwrap_or_default();
                let label = lang_label(name, None);
                if is_uhd(name) {
                    uhd += 1;
                }
                if label == "?" {
                    // first " - " prefix and last separator-delimited suffix of unlabelled names
                    if let Some((prefix, _)) = name.split_once(" - ") {
                        *unknown.entry(format!("prefix:{}", prefix.trim())).or_default() += 1;
                    }
                    let is_year = |t: &str| t.trim_matches(['(', ')']).parse::<u16>().is_ok();
                    if let Some(suffix) = name.rsplit(['_', '-', ' ']).next().filter(|t| !is_year(t)) {
                        *unknown.entry(format!("suffix:{}", suffix.to_lowercase())).or_default() += 1;
                    }
                }
                *labels.entry(label).or_default() += 1;
                let tmdb = entry["tmdb"]
                    .as_str()
                    .and_then(|t| t.parse::<i64>().ok())
                    .or(entry["tmdb"].as_i64());
                if tmdb == Some(examples) && shown < 20 {
                    shown += 1;
                    println!("  {} [{id_key} {}] -> {:?} / {}", name, entry[id_key], clean_title(name), lang_label(name, None));
                }
            }
            let total = list.len();
            let mut sorted: Vec<_> = labels.iter().collect();
            sorted.sort_by(|a, b| b.1.cmp(a.1));
            println!("== {var}: {total} entries, uhd {uhd}");
            for (label, n) in &sorted {
                println!("  {label:<10} {n:>7} {:.1}%", **n as f64 * 100.0 / total as f64);
            }
            let q = labels.get("?").copied().unwrap_or(0);
            println!("  '?' = {:.1}%", q as f64 * 100.0 / total as f64);
            let mut unk: Vec<_> = unknown.into_iter().collect();
            unk.sort_by(|a, b| b.1.cmp(&a.1));
            for (m, n) in unk.iter().take(15) {
                println!("  unrecognised {m} x{n}");
            }
        }
    }
}
