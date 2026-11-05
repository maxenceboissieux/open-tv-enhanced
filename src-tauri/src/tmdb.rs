//! Poster lookup on TMDB for movies/series whose provider image is missing or unusable
//! (some providers send `https://image.tmdb.org/t/p/w600_and_h900_bestv2` with no file name).
//! By tmdb id when the provider gave one, else by title and year. Found posters are written
//! back to the channel rows, so each title is asked once per import.

use crate::{media_type, settings, sql, utils::http_client_builder};
use anyhow::{Context, Result, bail};
use regex::Regex;
use reqwest::{StatusCode, Url};
use rusqlite::params;
use serde_json::Value;
use std::{
    collections::{HashMap, HashSet},
    sync::{LazyLock, Mutex},
    time::{Duration, Instant},
};

const API: &str = "https://api.themoviedb.org/3/";
const POSTER_BASE: &str = "https://image.tmdb.org/t/p/w500";

/// Titles TMDB had no poster for, this session: (source_id, media_type, name)
static MISSES: LazyLock<Mutex<HashSet<(i64, u8, String)>>> =
    LazyLock::new(|| Mutex::new(HashSet::new()));

static YEAR_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?:^|[^0-9])((?:19|20)[0-9]{2})\)?\s*$").unwrap());

/// Search terms from a provider title: scene separators become spaces, a trailing year is split
/// off (`Pink.Butterfly-2024` -> ("Pink Butterfly", 2024), `Picture.This2025` -> ("Picture This", 2025))
pub fn search_terms(title: &str) -> (String, Option<u16>) {
    let spaced = title.replace(['.', '_'], " ");
    let trimmed = spaced.trim();
    let (rest, year) = match YEAR_RE.captures(trimmed) {
        Some(c) => {
            let m = c.get(1).unwrap();
            (&trimmed[..m.start()], m.as_str().parse().ok())
        }
        None => (trimmed, None),
    };
    let query = rest
        .trim_end_matches(|c: char| c.is_whitespace() || matches!(c, '-' | '(' | '[' | '|'))
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    if query.is_empty() {
        (trimmed.to_string(), None)
    } else {
        (query, year)
    }
}

fn kind(media: u8) -> Result<&'static str> {
    match media {
        media_type::MOVIE => Ok("movie"),
        media_type::SERIE => Ok("tv"),
        _ => bail!("TMDB posters exist for movies and series only"),
    }
}

async fn get(key: &str, path: &str, query: &[(&str, String)]) -> Result<Value> {
    let mut url = Url::parse(API)?.join(path)?;
    url.query_pairs_mut().extend_pairs(query);
    // v3 keys are 32 hex chars; anything longer is a v4 read access token
    let v4 = key.len() > 32;
    if !v4 {
        url.query_pairs_mut().append_pair("api_key", key);
    }
    let mut request = http_client_builder().build()?.get(url);
    if v4 {
        request = request.bearer_auth(key);
    }
    let response = request.send().await?;
    match response.status() {
        StatusCode::UNAUTHORIZED => bail!("Clé TMDB refusée"),
        StatusCode::NOT_FOUND => Ok(Value::Null),
        s if !s.is_success() => bail!("TMDB a répondu {s}"),
        _ => Ok(response.json().await?),
    }
}

fn poster(value: &Value) -> Option<String> {
    value["poster_path"]
        .as_str()
        .filter(|p| p.starts_with('/'))
        .map(|p| format!("{POSTER_BASE}{p}"))
}

async fn lookup(key: &str, media: u8, tmdb: Option<i64>, title: &str) -> Result<Option<String>> {
    let kind = kind(media)?;
    if let Some(id) = tmdb.filter(|id| *id > 0) {
        if let Some(found) = poster(&get(key, &format!("{kind}/{id}"), &[]).await?) {
            return Ok(Some(found));
        }
    }
    let (query, year) = search_terms(title);
    let mut params = vec![("query", query)];
    if let Some(year) = year {
        let field = if media == media_type::SERIE { "first_air_date_year" } else { "year" };
        params.push((field, year.to_string()));
    }
    let results = get(key, &format!("search/{kind}"), &params).await?;
    Ok(results["results"]
        .as_array()
        .and_then(|list| list.iter().find_map(poster)))
}

/// TMDB pages of trending titles read (20 per page)
const TRENDING_PAGES: u32 = 3;
const TRENDING_TTL: Duration = Duration::from_secs(3 * 3600);

static TRENDING: LazyLock<Mutex<HashMap<u8, (Instant, Vec<i64>)>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

fn api_key() -> Result<Option<String>> {
    Ok(settings::get_settings()?
        .tmdb_api_key
        .map(|k| k.trim().to_string())
        .filter(|k| !k.is_empty()))
}

/// TMDB ids of the week's trending movies or series, best first; None without a TMDB key
pub async fn trending_ids(media: u8) -> Result<Option<Vec<i64>>> {
    let Some(key) = api_key()? else {
        return Ok(None);
    };
    if let Some((at, ids)) = TRENDING.lock().ok().and_then(|t| t.get(&media).cloned()) {
        if at.elapsed() < TRENDING_TTL {
            return Ok(Some(ids));
        }
    }
    let kind = kind(media)?;
    let mut ids: Vec<i64> = Vec::new();
    for page in 1..=TRENDING_PAGES {
        let body = get(&key, &format!("trending/{kind}/week"), &[("page", page.to_string())]).await?;
        let Some(results) = body["results"].as_array() else { break };
        ids.extend(results.iter().filter_map(|r| r["id"].as_i64()));
    }
    if let Ok(mut cache) = TRENDING.lock() {
        cache.insert(media, (Instant::now(), ids.clone()));
    }
    Ok(Some(ids))
}

/// TMDB poster for `channel_id`, written to its row (and to the other versions of the same
/// title); None when TMDB has none or no key is set
pub async fn resolve_poster(channel_id: i64) -> Result<Option<String>> {
    let Some(key) = api_key()? else {
        return Ok(None);
    };
    let (source_id, media, tmdb, name, title) = {
        let conn = sql::get_conn()?;
        conn.query_row(
            "SELECT source_id, media_type, tmdb, name, title FROM channels WHERE id = ?",
            [channel_id],
            |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, u8>(1)?,
                    r.get::<_, Option<i64>>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, Option<String>>(4)?,
                ))
            },
        )
        .context("Unknown channel")?
    };
    let miss_key = (source_id, media, name.clone());
    if MISSES.lock().is_ok_and(|m| m.contains(&miss_key)) {
        return Ok(None);
    }
    let title = title.unwrap_or_else(|| crate::versions::clean_title(&name));
    let Some(found) = lookup(&key, media, tmdb, &title).await? else {
        if let Ok(mut misses) = MISSES.lock() {
            misses.insert(miss_key);
        }
        return Ok(None);
    };
    let conn = sql::get_conn()?;
    conn.execute("UPDATE channels SET image = ?1 WHERE id = ?2", params![found, channel_id])?;
    if let Some(id) = tmdb.filter(|id| *id > 0) {
        conn.execute(
            "UPDATE channels SET image = ?1
            WHERE source_id = ?2 AND media_type = ?3 AND tmdb = ?4
            AND (image IS NULL OR image = ''
                OR (image LIKE '%image.tmdb.org/t/p/%' AND image NOT LIKE '%/t/p/%/%'))",
            params![found, source_id, media, id],
        )?;
    }
    Ok(Some(found))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splits_scene_titles() {
        assert_eq!(search_terms("Pink.Butterfly-2024"), ("Pink Butterfly".into(), Some(2024)));
        assert_eq!(search_terms("Picture.This2025"), ("Picture This".into(), Some(2025)));
        assert_eq!(search_terms("Kalki.2898.AD-2024"), ("Kalki 2898 AD".into(), Some(2024)));
        assert_eq!(search_terms("Matka (2024)"), ("Matka".into(), Some(2024)));
        assert_eq!(search_terms("km.17-2024"), ("km 17".into(), Some(2024)));
        assert_eq!(search_terms("Ted Lasso"), ("Ted Lasso".into(), None));
        assert_eq!(search_terms("2012"), ("2012".into(), None));
    }

    #[test]
    fn reads_poster_path() {
        let v: Value = serde_json::json!({"poster_path": "/abc.jpg"});
        assert_eq!(poster(&v).as_deref(), Some("https://image.tmdb.org/t/p/w500/abc.jpg"));
        assert_eq!(poster(&serde_json::json!({"poster_path": null})), None);
    }
}
