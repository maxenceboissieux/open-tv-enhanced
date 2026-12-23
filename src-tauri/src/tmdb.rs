//! Poster lookup on TMDB for movies/series whose provider image is missing or unusable
//! (some providers send `https://image.tmdb.org/t/p/w600_and_h900_bestv2` with no file name).
//! By tmdb id when the provider gave one, else by title and year. Found posters are written
//! back to the channel rows, so each title is asked once per import.

use crate::{
    media_type, settings, sql,
    types::{Channel, Filters},
    utils::http_client_builder,
};
use serde::Serialize;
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
const LANGUAGE: &str = "fr-FR";
const BACKDROP_BASE: &str = "https://image.tmdb.org/t/p/w1280";

/// Raw TMDB trending results per media type (French texts), best first
static TRENDING: LazyLock<Mutex<HashMap<u8, (Instant, Vec<Value>)>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));
static GENRES: LazyLock<Mutex<HashMap<u8, HashMap<i64, String>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));
static LOGOS: LazyLock<Mutex<HashMap<(u8, i64), Option<String>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

fn api_key() -> Result<Option<String>> {
    Ok(settings::get_settings()?
        .tmdb_api_key
        .map(|k| k.trim().to_string())
        .filter(|k| !k.is_empty()))
}

async fn trending_results(key: &str, media: u8) -> Result<Vec<Value>> {
    if let Some((at, results)) = TRENDING.lock().ok().and_then(|t| t.get(&media).cloned()) {
        if at.elapsed() < TRENDING_TTL {
            return Ok(results);
        }
    }
    let kind = kind(media)?;
    let mut results: Vec<Value> = Vec::new();
    for page in 1..=TRENDING_PAGES {
        let body = get(
            key,
            &format!("trending/{kind}/week"),
            &[("page", page.to_string()), ("language", LANGUAGE.to_string())],
        )
        .await?;
        let Some(list) = body["results"].as_array() else { break };
        results.extend(list.iter().filter(|r| r["id"].is_i64()).cloned());
    }
    if let Ok(mut cache) = TRENDING.lock() {
        cache.insert(media, (Instant::now(), results.clone()));
    }
    Ok(results)
}

/// TMDB ids of the week's trending movies or series, best first; None without a TMDB key
pub async fn trending_ids(media: u8) -> Result<Option<Vec<i64>>> {
    let Some(key) = api_key()? else {
        return Ok(None);
    };
    let results = trending_results(&key, media).await?;
    Ok(Some(results.iter().filter_map(|r| r["id"].as_i64()).collect()))
}

async fn genre_names(key: &str, media: u8) -> Result<HashMap<i64, String>> {
    if let Some(names) = GENRES.lock().ok().and_then(|g| g.get(&media).cloned()) {
        return Ok(names);
    }
    let body = get(key, &format!("genre/{}/list", kind(media)?), &[("language", LANGUAGE.to_string())]).await?;
    let names: HashMap<i64, String> = body["genres"]
        .as_array()
        .map(|list| {
            list.iter()
                .filter_map(|g| Some((g["id"].as_i64()?, g["name"].as_str()?.to_string())))
                .collect()
        })
        .unwrap_or_default();
    if let Ok(mut cache) = GENRES.lock() {
        cache.insert(media, names.clone());
    }
    Ok(names)
}

/// Title logo, French first, else English, else one without text language
async fn logo(key: &str, media: u8, id: i64) -> Result<Option<String>> {
    if let Some(found) = LOGOS.lock().ok().and_then(|l| l.get(&(media, id)).cloned()) {
        return Ok(found);
    }
    let body = get(
        key,
        &format!("{}/{id}/images", kind(media)?),
        &[("include_image_language", "fr,en,null".to_string())],
    )
    .await?;
    let logos = body["logos"].as_array().cloned().unwrap_or_default();
    let found = ["fr", "en", ""]
        .iter()
        .find_map(|lang| {
            logos.iter().find(|l| l["iso_639_1"].as_str().unwrap_or("") == *lang)
        })
        .and_then(|l| l["file_path"].as_str())
        .map(|p| format!("{POSTER_BASE}{}", p.replace(".svg", ".png")));
    if let Ok(mut cache) = LOGOS.lock() {
        cache.insert((media, id), found.clone());
    }
    Ok(found)
}

/// A trending title of the catalogue, with what the billboard shows of it
#[derive(Clone, Debug, Serialize)]
pub struct Featured {
    pub channel: Channel,
    /// Position among the featured titles, from 1
    pub rank: usize,
    pub backdrop: Option<String>,
    pub logo: Option<String>,
    pub overview: Option<String>,
    pub rating: Option<f64>,
    pub year: Option<String>,
    pub genres: Vec<String>,
}

/// The week's top trending titles found in the catalogue, with TMDB details; None without a key.
/// With movies and series together, the two trending lists merge by TMDB popularity (their ids
/// are matched apart: a movie and a series may share a number)
pub async fn featured(filters: Filters, limit: usize) -> Result<Option<Vec<Featured>>> {
    let Some(key) = api_key()? else {
        return Ok(None);
    };
    let medias: Vec<u8> = filters
        .media_types
        .clone()
        .unwrap_or_default()
        .into_iter()
        .filter(|m| *m == media_type::MOVIE || *m == media_type::SERIE)
        .collect();
    if medias.is_empty() {
        bail!("no media type");
    }
    let mut found: Vec<(f64, u8, Channel, Value)> = Vec::new();
    for &media in &medias {
        let results = trending_results(&key, media).await?;
        let ids: Vec<i64> = results.iter().filter_map(|r| r["id"].as_i64()).collect();
        let only = Filters { media_types: Some(vec![media]), ..filters.clone() };
        for channel in sql::search_ranked(only, &ids, limit)? {
            let Some(item) = results.iter().find(|r| r["id"].as_i64() == channel.tmdb) else { continue };
            found.push((item["popularity"].as_f64().unwrap_or(0.0), media, channel, item.clone()));
        }
    }
    if medias.len() > 1 {
        found.sort_by(|a, b| b.0.total_cmp(&a.0));
    }
    found.truncate(limit);
    let mut list = Vec::with_capacity(found.len());
    for (i, (_, media, channel, item)) in found.into_iter().enumerate() {
        let id = channel.tmdb.unwrap_or_default();
        let genres = genre_names(&key, media).await.unwrap_or_default();
        let text = |field: &str| item[field].as_str().map(str::trim).filter(|s| !s.is_empty()).map(String::from);
        list.push(Featured {
            rank: i + 1,
            backdrop: text("backdrop_path").map(|p| format!("{BACKDROP_BASE}{p}")),
            // A missing logo only means the title is written out
            logo: logo(&key, media, id).await.unwrap_or(None),
            overview: text("overview"),
            rating: item["vote_average"].as_f64().filter(|r| *r > 0.0),
            year: text("release_date")
                .or_else(|| text("first_air_date"))
                .map(|d| d.chars().take(4).collect()),
            genres: item["genre_ids"]
                .as_array()
                .map(|ids| ids.iter().filter_map(|g| genres.get(&g.as_i64()?).cloned()).take(3).collect())
                .unwrap_or_default(),
            channel,
        });
    }
    Ok(Some(list))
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

#[cfg(test)]
mod real_data {
    use super::*;

    /// Reads the app's database and calls TMDB: `cargo test --lib real_featured -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn real_featured() {
        let rt = tokio::runtime::Runtime::new().unwrap();
        for medias in [vec![media_type::MOVIE], vec![media_type::SERIE], vec![media_type::MOVIE, media_type::SERIE]] {
            let filters = Filters {
                source_ids: vec![1],
                media_types: Some(medias),
                page: 1,
                country: Some("FR".into()),
                ..Default::default()
            };
            let list = rt.block_on(featured(filters, 5)).unwrap().unwrap();
            for f in list {
                println!(
                    "{} {:?} v{:?} | {:?} {:?} {:?} | logo={} backdrop={} | {}",
                    f.rank,
                    f.channel.title,
                    f.channel.versions,
                    f.rating,
                    f.year,
                    f.genres,
                    f.logo.is_some(),
                    f.backdrop.is_some(),
                    f.overview.unwrap_or_default().chars().take(60).collect::<String>()
                );
            }
        }
    }
}
