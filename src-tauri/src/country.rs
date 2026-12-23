//! Country filter: providers tag categories with a country-ish prefix (`|FR| ✪ CANAL+`,
//! `FR: TF1`, `[UK] SPORTS`) or start them with the country spelled out (`FRANCE SÉRIES`).
//! It is read from the group name at query time; there are only a few thousand groups, so no
//! stored column is needed.

use crate::sql::{generate_placeholders, to_to_sql};
use anyhow::Result;
use rusqlite::{Connection, params_from_iter};
use serde::Serialize;
use std::collections::HashMap;

#[derive(Clone, PartialEq, Debug, Serialize)]
pub struct CountryCount {
    pub code: String,
    /// Visible categories
    pub count: u32,
    /// Channels the "all" grid would show
    pub channels: u32,
}

const DELIMITED_MAX: usize = 4;

/// First word of a category name -> the code providers put in their prefixes for it.
/// Includes the languages, local spellings and typos seen in real catalogues
const SPELLED_OUT: &[(&str, &[&str])] = &[
    ("AL", &["ALBANIA", "ALBANIAN"]),
    ("AT", &["AUSTRIA"]),
    ("AU", &["AUSTRALIA"]),
    ("BE", &["BELGIUM", "BELGIQUE"]),
    ("BG", &["BULGARIA", "BULGARIAN", "BULGARIYA"]),
    ("BR", &["BRAZIL", "BRASIL"]),
    ("CA", &["CANADA"]),
    ("CH", &["SWITZERLAND", "SUISSE"]),
    ("CN", &["CHINA", "CHINESE"]),
    ("DE", &["GERMANY", "GERMAN", "DEUTSCHLAND", "DEUTSCH", "ALLEMAGNE"]),
    ("DK", &["DENMARK", "DANMARK", "DANISH", "DANSK", "DANSKE"]),
    ("EN", &["ENGLISH"]),
    ("ES", &["SPAIN", "SPANISH", "ESPAÑA", "ESPANA", "ESPAGNE"]),
    ("FI", &["FINLAND", "FINNISH", "SUOMI", "SUOMEN"]),
    ("FR", &["FRANCE", "FRENCH", "FRANÇAIS", "FRANCAIS"]),
    ("GR", &["GREECE", "GREEK"]),
    ("HU", &["HUNGARY", "HUNGARIAN"]),
    ("IL", &["ISRAEL", "HEBREW"]),
    ("IN", &["INDIA", "INDIAN", "HINDI"]),
    ("IR", &["IRAN", "PERSIAN"]),
    ("IS", &["ICELAND", "ÍSLANDS", "ÍSLAND"]),
    ("IT", &["ITALY", "ITALIAN", "ITALIA", "ITALIE"]),
    ("JP", &["JAPAN", "JAPANESE"]),
    ("KR", &["KOREA", "KOREAN"]),
    ("KU", &["KURDISH"]),
    ("LA", &["LATINO"]),
    ("MT", &["MALTA"]),
    ("NL", &["NETHERLANDS", "NEDERLAND", "DUTCH"]),
    ("NO", &["NORWAY", "NORWEGIAN", "NORGE", "NORSK"]),
    ("PH", &["PHILIPPINES"]),
    ("PK", &["PAKISTAN"]),
    ("PL", &["POLAND", "POLISH", "POLSKA"]),
    ("PT", &["PORTUGAL"]),
    ("QC", &["QUÉBEC", "QUEBEC"]),
    ("RO", &["ROMANIA", "ROMANIAN"]),
    ("RU", &["RUSSIA", "RUSSIAN", "RUSSAIN"]),
    ("SE", &["SWEDEN", "SWEDISH", "SVERIGE", "SVENSK", "SVENSKA"]),
    ("SO", &["SOMALIA"]),
    ("TR", &["TURKEY", "TURKISH", "TURKSIH", "TÜRKIYE", "TURKIYE"]),
    ("US", &["USA"]),
];

/// Code of a country spelled out as the first whole word (`FRANCE SÉRIES`, `Germany: Kinder`)
fn spelled_out(name: &str) -> Option<String> {
    let word: String = name.chars().take_while(|c| c.is_alphabetic()).collect();
    let word = word.to_uppercase();
    SPELLED_OUT
        .iter()
        .find(|(_, words)| words.contains(&word.as_str()))
        .map(|(code, _)| code.to_string())
}

/// Country code of a category name, uppercased, from its prefix or its first word;
/// None when the name carries neither
pub fn country_code(group_name: &str) -> Option<String> {
    let name = group_name.trim_start();
    let mut chars = name.chars();
    let first = chars.next()?;
    let close = match first {
        '|' => Some('|'),
        '┃' => Some('┃'),
        '[' => Some(']'),
        _ => None,
    };
    if let Some(close) = close {
        let rest = chars.as_str();
        let inner = rest[..rest.find(close)?].trim();
        let count = inner.chars().count();
        let valid = (2..=DELIMITED_MAX).contains(&count)
            && inner.chars().all(|c| c.is_ascii_alphanumeric())
            && inner.chars().any(|c| c.is_ascii_alphabetic());
        return valid.then(|| inner.to_ascii_uppercase());
    }
    bare_prefix(name).or_else(|| spelled_out(name))
}

fn bare_prefix(name: &str) -> Option<String> {
    // Bare forms (`FR: x`, `FR | x`, `FR - x`): uppercase letters only, so names such as
    // `TF1 - x` or `Les - x` are not mistaken for a prefix
    let word_len = name.chars().take_while(|c| c.is_ascii_uppercase()).count();
    if !(2..=3).contains(&word_len) {
        return None;
    }
    let after = name[word_len..].trim_start();
    let sep = after.chars().next()?;
    match sep {
        ':' | '|' | '┃' => Some(name[..word_len].to_string()),
        '-' if after[1..].starts_with(' ') => Some(name[..word_len].to_string()),
        _ => None,
    }
}

fn groups(
    conn: &Connection,
    source_ids: &[i64],
    media_types: &[u8],
    only_visible: bool,
) -> Result<Vec<(i64, String)>> {
    let mut query = format!(
        "SELECT id, name FROM groups WHERE source_id IN ({}) AND (media_type IS NULL OR media_type IN ({}))",
        generate_placeholders(source_ids.len()),
        generate_placeholders(media_types.len()),
    );
    if only_visible {
        query += " AND hidden = 0";
    }
    let mut params: Vec<&dyn rusqlite::ToSql> = Vec::new();
    params.extend(to_to_sql(source_ids));
    params.extend(to_to_sql(media_types));
    let rows = conn
        .prepare(&query)?
        .query_map(params_from_iter(params), |r| {
            Ok((r.get::<_, i64>(0)?, r.get::<_, Option<String>>(1)?))
        })?
        .filter_map(Result::ok)
        .filter_map(|(id, name)| name.map(|n| (id, n)))
        .collect();
    Ok(rows)
}

fn slot<'a>(counts: &'a mut HashMap<String, CountryCount>, code: &str) -> &'a mut CountryCount {
    counts.entry(code.to_string()).or_insert_with(|| CountryCount {
        code: code.to_string(),
        count: 0,
        channels: 0,
    })
}

/// Codes found in the visible categories, most categories first
pub fn list_countries(
    conn: &Connection,
    source_ids: &[i64],
    media_types: &[u8],
) -> Result<Vec<CountryCount>> {
    let mut by_group: HashMap<i64, String> = HashMap::new();
    let mut counts: HashMap<String, CountryCount> = HashMap::new();
    for (id, name) in groups(conn, source_ids, media_types, false)? {
        if let Some(code) = country_code(&name) {
            by_group.insert(id, code);
        }
    }
    for (_, name) in groups(conn, source_ids, media_types, true)? {
        if let Some(code) = country_code(&name) {
            slot(&mut counts, &code).count += 1;
        }
    }
    let query = format!(
        "SELECT group_id, count(*) FROM channels
        WHERE source_id IN ({}) AND media_type IN ({})
        AND url IS NOT NULL AND hidden = 0 AND group_id IS NOT NULL
        GROUP BY group_id",
        generate_placeholders(source_ids.len()),
        generate_placeholders(media_types.len()),
    );
    let mut params: Vec<&dyn rusqlite::ToSql> = Vec::new();
    params.extend(to_to_sql(source_ids));
    params.extend(to_to_sql(media_types));
    let rows: Vec<(i64, u32)> = conn
        .prepare(&query)?
        .query_map(params_from_iter(params), |r| Ok((r.get(0)?, r.get(1)?)))?
        .filter_map(Result::ok)
        .collect();
    for (group, n) in rows {
        if let Some(code) = by_group.get(&group) {
            slot(&mut counts, code).channels += n;
        }
    }
    let mut list: Vec<CountryCount> = counts.into_values().collect();
    list.sort_by(|a, b| b.count.cmp(&a.count).then_with(|| a.code.cmp(&b.code)));
    Ok(list)
}

/// SQL condition restricting `column` (a group id) to the categories tagged `code`.
/// Empty when no country is selected; ids are integers read from the database, so inlining
/// them is safe and avoids SQLite's parameter limit
pub fn sql_filter(
    conn: &Connection,
    source_ids: &[i64],
    media_types: &[u8],
    code: Option<&str>,
    column: &str,
) -> Result<String> {
    let Some(code) = code else {
        return Ok(String::new());
    };
    let ids: Vec<String> = groups(conn, source_ids, media_types, false)?
        .into_iter()
        .filter(|(_, name)| country_code(name).as_deref() == Some(code))
        .map(|(id, _)| id.to_string())
        .collect();
    if ids.is_empty() {
        return Ok("\nAND 0".to_string());
    }
    Ok(format!("\nAND {column} IN ({})", ids.join(",")))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sql::{create_structure_on, migrations};

    #[test]
    fn reads_common_prefix_forms() {
        assert_eq!(country_code("|FR| ✪ CANAL+").as_deref(), Some("FR"));
        assert_eq!(country_code("|CA|  ✪ DAZN PPV").as_deref(), Some("CA"));
        assert_eq!(country_code("|4K| ✪ UHD 3840P").as_deref(), Some("4K"));
        assert_eq!(country_code("|LAT| ✪ X").as_deref(), Some("LAT"));
        assert_eq!(country_code("┃FR┃ SPORT").as_deref(), Some("FR"));
        assert_eq!(country_code("[uk] Sports").as_deref(), Some("UK"));
        assert_eq!(country_code("FR: TF1").as_deref(), Some("FR"));
        assert_eq!(country_code("FR : TF1").as_deref(), Some("FR"));
        assert_eq!(country_code("DE| Sport").as_deref(), Some("DE"));
        assert_eq!(country_code("US - News").as_deref(), Some("US"));
        assert_eq!(country_code("  |FR| x").as_deref(), Some("FR"));
    }

    #[test]
    fn ignores_names_without_prefix() {
        assert_eq!(country_code("Sport"), None);
        assert_eq!(country_code("TF1 - Info"), None);
        assert_eq!(country_code("Les - Films"), None);
        assert_eq!(country_code("US-Sports"), None);
        assert_eq!(country_code("|| x"), None);
        assert_eq!(country_code("|12| x"), None);
        assert_eq!(country_code("| ✪ FR"), None);
        assert_eq!(country_code("|FR x"), None);
        assert_eq!(country_code("┃"), None);
        assert_eq!(country_code(""), None);
    }

    #[test]
    fn reads_countries_spelled_out() {
        for (name, code) in [
            ("FRANCE SÉRIES", "FR"),
            ("FRANCE NETFLIX 2025", "FR"),
            ("FRANCE: TF1", "FR"),
            ("France", "FR"),
            ("GERMANY SERIE ⁴ᴷ ³⁸⁴⁰ᴾ", "DE"),
            ("ESPAÑA NETFLIX", "ES"),
            ("ÍSLANDS SERIES", "IS"),
            ("DANSKE FILM", "DK"),
            ("QUÉBEC SERIES", "QC"),
            ("CANADA WEST PPV", "CA"),
            ("BELGIUM SERIES (FR)", "BE"),
            ("ENGLISH SERIES (TR)", "EN"),
        ] {
            assert_eq!(country_code(name).as_deref(), Some(code), "{name}");
        }
        // A prefix wins over the words after it
        assert_eq!(country_code("|FR| ITALY").as_deref(), Some("FR"));
        // Whole first word only
        for name in ["NETFLIX SERIES", "INDIANA JONES", "SOUTH AFRICA SERIES", "VIAPLAY POLSKA SERIA", "NORDIC NETFLIX", "مسلسلات"] {
            assert_eq!(country_code(name), None, "{name}");
        }
    }

    fn db() -> Connection {
        let mut conn = Connection::open_in_memory().unwrap();
        create_structure_on(&conn).unwrap();
        migrations().to_latest(&mut conn).unwrap();
        conn.execute_batch("INSERT INTO sources (id, name) VALUES (1, 'a'), (2, 'b')").unwrap();
        let rows = [
            (1, "|FR| A", 1, 0, 0),
            (2, "|FR| B", 1, 0, 0),
            (3, "|US| C", 1, 0, 0),
            (4, "|FR| hidden", 1, 0, 1),
            (5, "|FR| series", 1, 2, 0),
            (6, "|FR| other source", 2, 0, 0),
            (7, "No prefix", 1, 0, 0),
        ];
        for (id, name, source, media, hidden) in rows {
            conn.execute(
                "INSERT INTO groups (id, name, source_id, media_type, hidden) VALUES (?, ?, ?, ?, ?)",
                rusqlite::params![id, name, source, media, hidden],
            )
            .unwrap();
        }
        // Counted like the "all" grid shows them: visible channels with a url, of the page's type
        let channels = [
            ("a1", 1, 1, 0, 0, "u"),
            ("a2", 1, 1, 0, 0, "u"),
            ("b1", 2, 1, 0, 0, "u"),
            ("b2 hidden", 2, 1, 0, 1, "u"),
            ("b3 no url", 2, 1, 0, 0, ""),
            ("in hidden group", 4, 1, 0, 0, "u"),
            ("series", 5, 1, 2, 0, "u"),
        ];
        for (name, group, source, media, hidden, url) in channels {
            conn.execute(
                "INSERT INTO channels (name, group_id, source_id, media_type, hidden, url) VALUES (?, ?, ?, ?, ?, NULLIF(?, ''))",
                rusqlite::params![name, group, source, media, hidden, url],
            )
            .unwrap();
        }
        conn
    }

    #[test]
    fn lists_visible_codes_by_count() {
        let conn = db();
        let list = list_countries(&conn, &[1], &[0]).unwrap();
        assert_eq!(
            list,
            vec![
                CountryCount { code: "FR".into(), count: 2, channels: 4 },
                CountryCount { code: "US".into(), count: 1, channels: 0 },
            ]
        );
        let both = list_countries(&conn, &[1, 2], &[0]).unwrap();
        assert_eq!(both[0], CountryCount { code: "FR".into(), count: 3, channels: 4 });
    }

    #[test]
    fn builds_group_filter() {
        let conn = db();
        assert_eq!(sql_filter(&conn, &[1], &[0], None, "group_id").unwrap(), "");
        assert_eq!(
            sql_filter(&conn, &[1], &[0], Some("FR"), "group_id").unwrap(),
            "\nAND group_id IN (1,2,4)"
        );
        assert_eq!(sql_filter(&conn, &[1], &[0], Some("JP"), "id").unwrap(), "\nAND 0");
    }
}

#[cfg(test)]
mod real_data {
    use super::*;

    /// `OTV_DB=/tmp/copy.sqlite cargo test --lib real_db_countries -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn real_db_countries() {
        let conn = Connection::open(std::env::var("OTV_DB").unwrap()).unwrap();
        for media in [0u8, 1, 2] {
            let list = list_countries(&conn, &[1], &[media]).unwrap();
            println!("{media}: {:?}", list.iter().take(12).map(|c| format!("{}={}", c.code, c.count)).collect::<Vec<_>>());
        }
        let f = sql_filter(&conn, &[1], &[0], Some("FR"), "group_id").unwrap();
        let n: i64 = conn
            .query_row(&format!("SELECT count(*) FROM channels WHERE source_id = 1 AND media_type = 0{f}"), [], |r| r.get(0))
            .unwrap();
        println!("FR live channels: {n}");
    }
}
