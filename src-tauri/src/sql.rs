use std::vec;
use std::{collections::HashMap, sync::LazyLock};

use crate::country;
use crate::log::log;
use crate::sort_type;
use crate::types::{
    ChannelPreserve, CustomChannel, CustomChannelExtraData, EPGNotify, ExportedGroup, Group,
    IdName, Season,
};
use crate::{
    media_type, source_type, versions,
    types::{Channel, ChannelHttpHeaders, Filters, Source},
    view_type,
};
use anyhow::{Context, Result, anyhow};
use directories::ProjectDirs;
use r2d2::{Pool, PooledConnection};
use r2d2_sqlite::SqliteConnectionManager;
use rusqlite::{OptionalExtension, Row, Transaction, params, params_from_iter};
use rusqlite_migration::{M, Migrations};

const PAGE_SIZE: u8 = 36;
pub const DB_NAME: &str = "db.sqlite";
static CONN: LazyLock<Pool<SqliteConnectionManager>> = LazyLock::new(|| create_connection_pool());

pub fn get_conn() -> Result<PooledConnection<SqliteConnectionManager>> {
    CONN.try_get().context("No sqlite conns available")
}

fn create_connection_pool() -> Pool<SqliteConnectionManager> {
    let manager = SqliteConnectionManager::file(get_and_create_sqlite_db_path());
    r2d2::Pool::builder().max_size(20).build(manager).unwrap()
}

fn get_and_create_sqlite_db_path() -> String {
    let mut path = ProjectDirs::from("dev", "fredol", "open-tv")
        .unwrap()
        .data_dir()
        .to_owned();
    if !path.exists() {
        std::fs::create_dir_all(&path).unwrap();
    }
    path.push(DB_NAME);
    return path.to_string_lossy().to_string();
}

fn create_structure() -> Result<()> {
    let sql = get_conn()?;
    create_structure_on(&sql)
}

pub(crate) fn create_structure_on(sql: &rusqlite::Connection) -> Result<()> {
    sql.execute_batch(
        r#"
CREATE TABLE "sources" (
  "id"          INTEGER PRIMARY KEY,
  "name"        varchar(100),
  "source_type" integer,
  "url"         varchar(500),
  "username"    varchar(100),
  "password"    varchar(100),
  "enabled"     integer DEFAULT 1
);

CREATE TABLE "channels" (
  "id" INTEGER PRIMARY KEY,
  "name" varchar(100),
  "image" varchar(500),
  "url" varchar(500),
  "media_type" integer,
  "source_id" integer,
  "favorite" integer,
  "series_id" integer,
  "group_id" integer,
  FOREIGN KEY (source_id) REFERENCES sources(id)
  FOREIGN KEY (group_id) REFERENCES groups(id)
);

CREATE TABLE "settings" (
  "key" VARCHAR(50) PRIMARY KEY,
  "value" VARCHAR(100)
);

CREATE TABLE "groups" (
  "id" INTEGER PRIMARY KEY,
  "name" varchar(100),
  "image" varchar(500),
  "source_id" integer,
  FOREIGN KEY (source_id) REFERENCES sources(id)
);

CREATE INDEX index_channel_name ON channels(name);
CREATE UNIQUE INDEX channels_unique ON channels(name, url);

CREATE UNIQUE INDEX index_source_name ON sources(name);
CREATE INDEX index_source_enabled ON sources(enabled);

CREATE UNIQUE INDEX index_group_unique ON groups(name, source_id);
CREATE INDEX index_group_name ON groups(name);

CREATE INDEX index_channel_source_id ON channels(source_id);
CREATE INDEX index_channel_favorite ON channels(favorite);
CREATE INDEX index_channel_series_id ON channels(series_id);
CREATE INDEX index_channel_group_id ON channels(group_id);
CREATE INDEX index_channel_media_type ON channels(media_type);

CREATE INDEX index_group_source_id ON groups(source_id);
"#,
    )?;
    Ok(())
}

fn structure_exists() -> Result<bool> {
    let sql = get_conn()?;
    let table_exists: bool = sql
        .query_row(
            "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'channels' LIMIT 1",
            [],
            |row| row.get::<_, u8>(0),
        )
        .optional()?
        .is_some();
    Ok(table_exists)
}

pub fn create_or_initialize_db() -> Result<()> {
    if !structure_exists()? {
        create_structure()?;
    }
    apply_migrations()?;
    Ok(())
}

fn apply_migrations() -> Result<()> {
    let mut sql = get_conn()?;
    migrations().to_latest(&mut sql)?;
    Ok(())
}

pub(crate) fn migrations() -> Migrations<'static> {
    Migrations::new(vec![
        M::up(
            r#"
                DROP INDEX IF EXISTS channels_unique;
                CREATE UNIQUE INDEX channels_unique ON channels(name, url, source_id);
                CREATE TABLE IF NOT EXISTS "channel_http_headers" (
                    "id" INTEGER PRIMARY KEY,
                    "channel_id" integer,
                    "referrer" varchar(500),
                    "user_agent" varchar(500),
                    "http_origin" varchar(500),
                    "ignore_ssl" integer DEFAULT 0,
                    FOREIGN KEY (channel_id) REFERENCES channels(id) ON DELETE CASCADE
                );
                CREATE UNIQUE INDEX IF NOT EXISTS index_channel_http_headers_channel_id ON channel_http_headers(channel_id);
                ALTER TABLE sources ADD COLUMN use_tvg_id integer;
                UPDATE sources SET use_tvg_id = 1 WHERE source_type in (0,1);
            "#,
        ),
        M::up(
            r#"
                ALTER TABLE channels ADD COLUMN stream_id integer;
                CREATE INDEX IF NOT EXISTS index_channels_stream_id on channels(stream_id);
                CREATE TABLE IF NOT EXISTS "epg" (
                  "id" INTEGER PRIMARY KEY,
                  "epg_id" varchar(25),
                  "channel_name" varchar(100),
                  "title" varchar(100),
                  "start_timestamp" INTEGER
                );
                CREATE UNIQUE INDEX IF NOT EXISTS index_epg_epg_id on epg(epg_id);
            "#,
        ),
        M::up(
            r#"
              ALTER TABLE channels ADD COLUMN last_watched integer;
              CREATE INDEX index_channels_last_watched on channels(last_watched);

              DROP INDEX IF EXISTS channels_unique;
              DELETE FROM channels
              WHERE ROWID NOT IN (
                  SELECT MIN(ROWID)
                  FROM channels
                  GROUP BY name, source_id
              );
              CREATE UNIQUE INDEX channels_unique ON channels(name, source_id);
            "#,
        ),
        M::up(
            r#"
              ALTER TABLE channels ADD COLUMN tv_archive integer;
              CREATE INDEX index_channels_tv_archive on channels(tv_archive);
            "#,
        ),
        M::up(
            r#"
              ALTER TABLE groups
              ADD COLUMN media_type INTEGER;
              CREATE INDEX index_groups_media_type ON groups(media_type);

              ALTER TABLE channels
              ADD COLUMN season_id INTEGER;
              CREATE INDEX index_channels_season_id ON channels(season_id);

              ALTER TABLE channels
              ADD COLUMN episode_num INTEGER;
              CREATE INDEX index_channels_episode_num on channels(episode_num);

              CREATE TABLE IF NOT EXISTS "seasons" (
                "id" INTEGER PRIMARY KEY,
                "name" VARCHAR(50),
                "season_number" INTEGER,
                "series_id" INTEGER,
                "source_id" INTEGER,
                "image" varchar(200),
                FOREIGN KEY (source_id) REFERENCES sources(id) ON DELETE CASCADE
              );
              CREATE INDEX index_seasons_name ON seasons(name);
              CREATE UNIQUE INDEX unique_seasons ON seasons(season_number, series_id, source_id);
            "#,
        ),
        M::up(
            r#"
              DROP INDEX IF EXISTS channels_unique;
              CREATE UNIQUE INDEX channels_unique ON channels(name, source_id, url, series_id, season_id);
        "#,
        ),
        M::up(
            r#"
              ALTER TABLE sources ADD COLUMN user_agent varchar(500);
              ALTER TABLE sources ADD COLUMN max_streams integer;
              ALTER TABLE sources ADD COLUMN stream_user_agent varchar(500);
              ALTER TABLE channels ADD COLUMN hidden integer DEFAULT 0;
              ALTER TABLE groups ADD COLUMN hidden integer DEFAULT 0;
              CREATE INDEX index_channels_hidden ON channels(hidden);
              CREATE INDEX index_groups_hidden ON groups(hidden);
              ANALYZE;
            "#,
        ),
        M::up(
            r#"
              ALTER TABLE sources ADD COLUMN last_updated integer;
              ANALYZE;
            "#,
        ),
        M::up(
            r#"
              DELETE FROM channel_http_headers
              WHERE channel_id IS NULL
              OR channel_id NOT IN (SELECT id FROM channels);
            "#,
        ),
        M::up("ALTER TABLE channels ADD COLUMN logo varchar(500);"),
        // Matching improved: recompute every live logo once; custom channels never get a clean logo
        M::up(
            r#"
              UPDATE channels SET logo = NULL WHERE media_type = 0;
              UPDATE channels SET logo = '' WHERE source_id IN (SELECT id FROM sources WHERE source_type = 3);
            "#,
        ),
        // Version grouping: tmdb id, clean title, language label and uhd flag (movies and series)
        M::up(
            r#"
              ALTER TABLE channels ADD COLUMN tmdb INTEGER;
              ALTER TABLE channels ADD COLUMN title TEXT;
              ALTER TABLE channels ADD COLUMN lang TEXT;
              ALTER TABLE channels ADD COLUMN uhd INTEGER;
              CREATE INDEX IF NOT EXISTS index_channels_tmdb ON channels(source_id, media_type, tmdb);
              CREATE INDEX IF NOT EXISTS index_channels_title ON channels(title);
            "#,
        ),
        // Grouped grid sorted by title walks this index instead of sorting every version
        M::up(
            r#"
              DROP INDEX IF EXISTS index_channels_title;
              CREATE INDEX IF NOT EXISTS index_channels_sort ON channels(media_type, COALESCE(title, name));
            "#,
        ),
    ])
}

pub fn drop_db() -> Result<()> {
    let sql = get_conn()?;
    sql.execute_batch(
        "DROP TABLE channels; DROP TABLE groups; DROP TABLE sources; DROP TABLE settings;",
    )?;
    Ok(())
}

pub fn create_or_find_source_by_name(tx: &Transaction, source: &Source) -> Result<i64> {
    let id: Option<i64> = tx
        .query_row(
            "SELECT id FROM sources WHERE name = ?1",
            params![source.name],
            |r| r.get(0),
        )
        .optional()?;
    if let Some(id) = id {
        return Ok(id);
    }
    tx.execute(
    "INSERT INTO sources (name, source_type, url, username, password, use_tvg_id, user_agent, max_streams, last_updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    params![source.name, source.source_type.clone() as u8, source.url, source.username, source.password, source.use_tvg_id, source.user_agent, source.max_streams, chrono::Utc::now().timestamp()],
    )?;
    Ok(tx.last_insert_rowid())
}

pub fn insert_season(tx: &Transaction, season: Season) -> Result<i64> {
    tx.execute(
        r#"
        INSERT INTO seasons (name, image, series_id, season_number, source_id)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT (series_id, season_number, source_id)
        DO UPDATE SET
          image = excluded.image,
          name = excluded.name
        "#,
        params![
            season.name,
            season.image,
            season.series_id,
            season.season_number,
            season.source_id,
        ],
    )?;
    Ok(tx.query_row(
        r#"
        SELECT id
        FROM seasons
        WHERE series_id = ?
        AND season_number = ?
        AND source_id = ?
      "#,
        params![season.series_id, season.season_number, season.source_id],
        |r| r.get(0),
    )?)
}

pub fn insert_channel(tx: &Transaction, channel: Channel) -> Result<()> {
    let annotate = channel.media_type == media_type::MOVIE || channel.media_type == media_type::SERIE;
    let title = annotate.then(|| versions::clean_title(&channel.name));
    let lang = annotate.then(|| versions::lang_label(&channel.name, channel.group.as_deref()));
    let uhd = annotate.then(|| versions::is_uhd(&channel.name));
    tx.execute(
        r#"
INSERT INTO channels (name, group_id, image, url, source_id, media_type, series_id, favorite, stream_id, tv_archive, season_id, episode_num, logo, tmdb, title, lang, uhd)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
ON CONFLICT (name, source_id, url, series_id, season_id)
DO UPDATE SET
    url = excluded.url,
    media_type = excluded.media_type,
    stream_id = excluded.stream_id,
    image = excluded.image,
    series_id = excluded.series_id,
    tv_archive = excluded.tv_archive,
    season_id = excluded.season_id,
    logo = excluded.logo,
    tmdb = excluded.tmdb,
    title = excluded.title,
    lang = excluded.lang,
    uhd = excluded.uhd;
"#,
        params![
            channel.name,
            channel.group_id,
            channel.image,
            channel.url,
            channel.source_id,
            channel.media_type as u8,
            channel.series_id,
            channel.favorite,
            channel.stream_id,
            channel.tv_archive,
            channel.season_id,
            channel.episode_num,
            channel.logo,
            channel.tmdb,
            title,
            lang,
            uhd
        ],
    )?;
    Ok(())
}

pub fn insert_channel_headers(tx: &Transaction, headers: ChannelHttpHeaders) -> Result<()> {
    tx.execute(
        r#"
INSERT OR IGNORE INTO channel_http_headers (channel_id, referrer, user_agent, http_origin, ignore_ssl)
VALUES (?, ?, ?, ?, ?);
"#,
        params![
            headers.channel_id,
            headers.referrer,
            headers.user_agent,
            headers.http_origin,
            headers.ignore_ssl
        ],
    )?;
    Ok(())
}

fn get_or_insert_group(
    tx: &Transaction,
    group: &str,
    image: &Option<String>,
    source_id: &i64,
    media_type: u8,
) -> Result<i64> {
    let rows_changed = tx.execute(
        r#"
        INSERT OR IGNORE INTO groups (name, image, source_id, media_type)
        VALUES (?, ?, ?, ?);
        "#,
        params![group, &image, source_id, media_type],
    )?;
    if rows_changed == 0 {
        return Ok(tx.query_row(
            "SELECT id FROM groups WHERE name = ? and source_id = ?",
            params![group, source_id],
            |row| row.get::<_, i64>("id"),
        )?);
    }
    Ok(tx.last_insert_rowid())
}

pub fn set_channel_group_id(
    groups: &mut HashMap<String, i64>,
    channel: &mut Channel,
    tx: &Transaction,
    source_id: &i64,
) -> Result<()> {
    if channel.group.is_none() {
        return Ok(());
    }
    if !groups.contains_key(channel.group.as_ref().unwrap()) {
        let id = get_or_insert_group(
            tx,
            channel.group.as_ref().unwrap(),
            &channel.image,
            source_id,
            channel.media_type,
        )?;
        groups.insert(channel.group.clone().unwrap(), id);
        channel.group_id = Some(id);
    } else {
        channel.group_id = groups
            .get(channel.group.as_ref().unwrap())
            .map(|x| x.to_owned());
    }
    Ok(())
}

pub fn get_channel_headers_by_id(id: i64) -> Result<Option<ChannelHttpHeaders>> {
    let sql = get_conn()?;
    let headers = sql
        .query_row(
            "SELECT * FROM channel_http_headers WHERE channel_id = ?",
            params![id],
            row_to_channel_headers,
        )
        .optional()?;
    Ok(headers)
}

fn row_to_channel_headers(row: &Row) -> Result<ChannelHttpHeaders, rusqlite::Error> {
    Ok(ChannelHttpHeaders {
        id: row.get("id")?,
        channel_id: row.get("channel_id")?,
        http_origin: row.get("http_origin")?,
        referrer: row.get("referrer")?,
        user_agent: row.get("user_agent")?,
        ignore_ssl: row.get("ignore_ssl")?,
    })
}

pub fn get_settings() -> Result<HashMap<String, String>> {
    let sql = get_conn()?;
    let map = sql
        .prepare("SELECT key, value FROM Settings")?
        .query_map([], |row| {
            let key: String = row.get(0)?;
            let value: String = row.get(1)?;
            Ok((key, value))
        })?
        .filter_map(Result::ok)
        .collect();
    Ok(map)
}

pub fn update_settings(map: HashMap<String, Option<String>>) -> Result<()> {
    let mut sql: PooledConnection<SqliteConnectionManager> = get_conn()?;
    let tx = sql.transaction()?;
    for (key, value) in map {
        tx.execute(
            r#"
            INSERT INTO Settings (key, value)
            VALUES (?1, ?2)
            ON CONFLICT(key) DO UPDATE SET value = ?2
            "#,
            params![key, value],
        )?;
    }
    tx.commit()?;
    Ok(())
}

pub fn search(filters: Filters) -> Result<Vec<Channel>> {
    if filters.view_type == view_type::CATEGORIES
        && filters.group_id.is_none()
        && filters.series_id.is_none()
    {
        return search_group(filters);
    }
    if filters.view_type == view_type::HIDDEN {
        return search_hidden(filters);
    }
    if filters.series_id.is_some() && filters.season.is_none() {
        return search_series(filters);
    }
    let conn = get_conn()?;
    search_on(&conn, filters)
}

/// Channel listing (the `search` cases that read `channels` directly), one row per channel or,
/// with `group_versions`, one row per title
fn search_on(conn: &rusqlite::Connection, filters: Filters) -> Result<Vec<Channel>> {
    let offset: u16 = filters.page as u16 * PAGE_SIZE as u16 - PAGE_SIZE as u16;
    let media_types = match filters.series_id.is_some() {
        true => vec![1],
        false => filters.media_types.clone().context("no media types")?,
    };
    let (conditions, mut params) = channel_conditions(conn, &filters, &media_types)?;
    let order = match filters.sort {
        sort_type::ALPHABETICAL_DESC => "DESC",
        _ => "ASC",
    };
    if groups_versions(&filters, &media_types) {
        return search_grouped(conn, &filters, conditions, params, order, offset);
    }
    let mut sql_query = format!("SELECT * FROM channels\nWHERE {conditions}");
    if filters.view_type == view_type::HISTORY {
        sql_query += "\nORDER BY last_watched DESC";
    } else if filters.season.is_some() {
        sql_query += &format!("\nORDER BY episode_num {0}, name {0}", order)
    } else if filters.sort != sort_type::PROVIDER {
        sql_query += &format!("\nORDER BY name {}", order);
    }
    sql_query += "\nLIMIT ?, ?";
    params.push(Box::new(offset));
    params.push(Box::new(PAGE_SIZE));
    let mut channels: Vec<Channel> = conn
        .prepare(&sql_query)?
        .query_map(params_from_iter(params), row_to_channel)?
        .filter_map(Result::ok)
        .collect();
    fill_episode_images(conn, &mut channels)?;
    Ok(channels)
}

/// Episodes without a picture take their season's, else their series' poster
fn fill_episode_images(conn: &rusqlite::Connection, channels: &mut [Channel]) -> Result<()> {
    let mut stmt = conn.prepare_cached(
        r#"
        SELECT COALESCE(NULLIF(TRIM(s.image), ''), (
          SELECT image FROM channels
          WHERE media_type = ? AND source_id = s.source_id AND url = CAST(s.series_id AS TEXT)
          AND image IS NOT NULL AND TRIM(image) != ''
          LIMIT 1
        ))
        FROM seasons s WHERE s.id = ?"#,
    )?;
    let mut cache: HashMap<i64, Option<String>> = HashMap::new();
    for c in channels.iter_mut() {
        let missing = c.image.as_deref().is_none_or(|i| i.trim().is_empty());
        let Some(season) = c.season_id.filter(|_| missing && c.media_type == media_type::MOVIE) else {
            continue;
        };
        if !cache.contains_key(&season) {
            let found = stmt
                .query_row(params![media_type::SERIE, season], |r| r.get::<_, Option<String>>(0))
                .optional()?
                .flatten();
            cache.insert(season, found);
        }
        if let Some(image) = &cache[&season] {
            c.image = Some(image.clone());
        }
    }
    Ok(())
}

/// Catalogue titles among `ranked` (TMDB ids, best first), one card per title in that order
pub fn search_ranked(filters: Filters, ranked: &[i64], limit: usize) -> Result<Vec<Channel>> {
    let conn = get_conn()?;
    search_ranked_on(&conn, filters, ranked, limit)
}

fn search_ranked_on(
    conn: &rusqlite::Connection,
    filters: Filters,
    ranked: &[i64],
    limit: usize,
) -> Result<Vec<Channel>> {
    let filters = Filters {
        tmdb_ids: Some(ranked.to_vec()),
        group_versions: true,
        view_type: view_type::ALL,
        sort: sort_type::PROVIDER,
        query: None,
        series_id: None,
        group_id: None,
        season: None,
        ..filters
    };
    let mut found: Vec<Channel> = Vec::new();
    for page in 1..=ranked.len().div_ceil(PAGE_SIZE as usize).max(1) {
        let rows = search_on(conn, Filters { page: page as u8, ..filters.clone() })?;
        let done = rows.len() < PAGE_SIZE as usize;
        found.extend(rows);
        if done {
            break;
        }
    }
    let rank = |c: &Channel| ranked.iter().position(|t| Some(*t) == c.tmdb).unwrap_or(usize::MAX);
    found.sort_by_key(|c| rank(c));
    // one card per title even when several sources carry it
    let mut seen = std::collections::HashSet::new();
    found.retain(|c| seen.insert(c.tmdb));
    found.truncate(limit);
    Ok(found)
}

/// Versions are grouped on the movies/series "all" grid only
fn groups_versions(filters: &Filters, media_types: &[u8]) -> bool {
    filters.group_versions
        && filters.view_type == view_type::ALL
        && filters.series_id.is_none()
        && !media_types.is_empty()
        && media_types
            .iter()
            .all(|t| *t == media_type::MOVIE || *t == media_type::SERIE)
}

/// One row per title: versions sharing source, type and tmdb id merge, the others stay alone.
/// Filters apply before grouping; sort and pagination apply to groups. The row shown is the
/// group's first visible version in provider order (lowest id).
///
/// The page query walks the channels in the target order (rowid, or `index_channels_sort` for
/// titles) and keeps only representatives, so it stops once the page is full; counts,
/// favorites and the preferred flag are then computed for the page's groups only.
fn search_grouped(
    conn: &rusqlite::Connection,
    filters: &Filters,
    conditions: String,
    mut params: Vec<Box<dyn rusqlite::ToSql>>,
    order: &str,
    offset: u16,
) -> Result<Vec<Channel>> {
    let page_query = grouped_page_sql(filters, &conditions, order);
    // the conditions appear twice: on the row and on its lower-id versions
    let page_params = params
        .iter()
        .chain(params.iter())
        .map(|p| p.as_ref())
        .chain([&offset as &dyn rusqlite::ToSql, &PAGE_SIZE]);
    let mut channels: Vec<Channel> = conn
        .prepare(&page_query)?
        .query_map(params_from_iter(page_params), row_to_channel)?
        .filter_map(Result::ok)
        .collect();

    let preferred = filters.preferred_version.as_deref().unwrap_or("");
    let tmdbs: Vec<i64> = channels.iter().filter_map(|c| c.tmdb).filter(|t| *t > 0).collect();
    let mut groups: HashMap<(i64, u8, i64), (u32, bool, bool)> = HashMap::new();
    if !tmdbs.is_empty() {
        let labels = versions::preferred_labels(preferred);
        let has_preferred = match labels.is_empty() {
            true => "0".to_string(),
            false => format!("lang IN ({})", generate_placeholders(labels.len())),
        };
        let groups_query = format!(
            r#"
            SELECT source_id, media_type, tmdb, COUNT(*), MAX(favorite),
                   MAX(CASE WHEN {has_preferred} THEN 1 ELSE 0 END)
            FROM channels
            WHERE {conditions}
            AND tmdb IN ({})
            GROUP BY source_id, media_type, tmdb"#,
            generate_placeholders(tmdbs.len())
        );
        // the label placeholders come first in the query text
        params.splice(0..0, labels.iter().map(|l| Box::new(*l) as Box<dyn rusqlite::ToSql>));
        params.extend(tmdbs.iter().map(|t| Box::new(*t) as Box<dyn rusqlite::ToSql>));
        let mut stmt = conn.prepare(&groups_query)?;
        let rows = stmt.query_map(params_from_iter(params), |row| {
            Ok((
                (row.get(0)?, row.get(1)?, row.get(2)?),
                (row.get(3)?, row.get(4)?, row.get(5)?),
            ))
        })?;
        for row in rows {
            let (key, value) = row?;
            groups.insert(key, value);
        }
    }
    for c in channels.iter_mut() {
        let group = match (c.source_id, c.tmdb) {
            (Some(source), Some(tmdb)) if tmdb > 0 => groups.get(&(source, c.media_type, tmdb)),
            _ => None,
        };
        let (versions, favorite, has_preferred) = group.copied().unwrap_or((
            1,
            c.favorite,
            versions::satisfies(preferred, c.lang.as_deref().unwrap_or("")),
        ));
        c.versions = Some(versions);
        c.favorite = favorite;
        c.has_preferred = Some(has_preferred);
    }
    Ok(channels)
}

/// Group representatives (lowest-id visible version of each title), in the grid order, paged.
/// Binds the conditions' parameters twice, then offset and page size.
fn grouped_page_sql(filters: &Filters, conditions: &str, order: &str) -> String {
    let order_by = match filters.sort {
        sort_type::PROVIDER => "c.id".to_string(),
        _ => format!("COALESCE(c.title, c.name) {order}, c.id {order}"),
    };
    format!(
        r#"
        SELECT c.* FROM channels c
        WHERE {conditions}
        AND (c.tmdb IS NULL OR c.tmdb <= 0 OR NOT EXISTS (
          SELECT 1 FROM channels
          WHERE source_id = c.source_id AND media_type = c.media_type AND tmdb = c.tmdb
          AND id < c.id
          AND {conditions}
        ))
        ORDER BY {order_by}
        LIMIT ?, ?"#
    )
}

/// WHERE clause (without the keyword) and its parameters for the channels `search` lists:
/// text or keywords, sources, types, visible with a url, then view, series/category/country
/// and season. Shared with the versions of a grouped title so both see the same rows.
fn channel_conditions(
    conn: &rusqlite::Connection,
    filters: &Filters,
    media_types: &[u8],
) -> Result<(String, Vec<Box<dyn rusqlite::ToSql>>)> {
    let query = filters.query.as_deref().unwrap_or("");
    let keywords: Vec<String> = match filters.use_keywords {
        true => query.split(" ").map(|f| format!("%{f}%")).collect(),
        false => vec![format!("%{query}%")],
    };
    let mut sql_query = format!(
        r#"({})
        AND media_type IN ({})
        AND source_id IN ({})
        AND url IS NOT NULL
        AND hidden = 0"#,
        get_keywords_sql(keywords.len()),
        generate_placeholders(media_types.len()),
        generate_placeholders(filters.source_ids.len()),
    );
    let mut params: Vec<Box<dyn rusqlite::ToSql>> = Vec::with_capacity(
        3 + media_types.len() + filters.source_ids.len() + keywords.len(),
    );
    params.extend(keywords.into_iter().map(|k| Box::new(k) as Box<dyn rusqlite::ToSql>));
    params.extend(media_types.iter().map(|t| Box::new(*t) as Box<dyn rusqlite::ToSql>));
    params.extend(filters.source_ids.iter().map(|s| Box::new(*s) as Box<dyn rusqlite::ToSql>));
    if filters.view_type == view_type::FAVORITES && filters.series_id.is_none() {
        sql_query += "\nAND favorite = 1";
    }
    if let Some(series_id) = filters.series_id {
        sql_query += "\nAND series_id = ?";
        params.push(Box::new(series_id));
    } else if let Some(group_id) = filters.group_id {
        sql_query += "\nAND group_id = ?";
        params.push(Box::new(group_id));
    } else {
        sql_query += &country::sql_filter(
            conn,
            &filters.source_ids,
            media_types,
            filters.country.as_deref(),
            "group_id",
        )?;
    }
    if let Some(season) = filters.season {
        sql_query += "\nAND season_id = ?";
        params.push(Box::new(season));
    }
    if filters.view_type == view_type::HISTORY {
        sql_query += "\nAND last_watched IS NOT NULL";
    }
    if let Some(ids) = &filters.tmdb_ids {
        // integers, inlined like the country's group ids
        let ids: Vec<String> = ids.iter().map(i64::to_string).collect();
        sql_query += &match ids.is_empty() {
            true => "\nAND 0".to_string(),
            false => format!("\nAND tmdb IN ({})", ids.join(",")),
        };
    }
    Ok((sql_query, params))
}

fn search_series(filters: Filters) -> Result<Vec<Channel>> {
    let sql = get_conn()?;
    let offset: u16 = filters.page as u16 * PAGE_SIZE as u16 - PAGE_SIZE as u16;
    let query = filters.query.unwrap_or("".to_string());
    let keywords: Vec<String> = match filters.use_keywords {
        true => query
            .split(" ")
            .map(|f| format!("%{f}%").to_string())
            .collect(),
        false => vec![format!("%{query}%")],
    };
    let mut sql_query = format!(
        r#"
      SELECT *
      FROM seasons
      WHERE ({})
      AND source_id = ?
      AND series_id = ?
      "#,
        get_keywords_sql(keywords.len()),
    );
    let order = match filters.sort {
        sort_type::ALPHABETICAL_DESC => "DESC",
        _ => "ASC",
    };
    sql_query += &format!("\nORDER BY season_number {}", order);
    sql_query += "\nLIMIT ?, ?";
    let mut params: Vec<&dyn rusqlite::ToSql> =
        Vec::with_capacity(2 + filters.source_ids.len() + keywords.len());
    params.extend(to_to_sql(&keywords));
    params.push(filters.source_ids.first().context("no source ids")?);
    params.push(filters.series_id.as_ref().context("no series id")?);
    params.push(&offset);
    params.push(&PAGE_SIZE);
    let channels: Vec<Channel> = sql
        .prepare(&sql_query)?
        .query_map(params_from_iter(params), season_row_to_channel)?
        .filter_map(Result::ok)
        .collect();
    Ok(channels)
}

fn season_row_to_channel(row: &Row) -> std::result::Result<Channel, rusqlite::Error> {
    Ok(Channel {
        id: row.get("id")?,
        image: row.get("image")?,
        favorite: false,
        group: None,
        group_id: None,
        media_type: media_type::SEASON,
        name: row.get("name")?,
        series_id: row.get("series_id")?,
        season_id: None,
        source_id: None,
        stream_id: None,
        tv_archive: None,
        url: None,
        episode_num: None,
        hidden: Some(false),
        logo: None,
        ..Default::default()
    })
}

use crate::bulk_action_type;

fn get_action_params(action: u8) -> Result<(&'static str, u8)> {
    match action {
        bulk_action_type::HIDE => Ok((bulk_action_type::FIELD_HIDDEN, 1)),
        bulk_action_type::UNHIDE => Ok((bulk_action_type::FIELD_HIDDEN, 0)),
        bulk_action_type::FAVORITE => Ok((bulk_action_type::FIELD_FAVORITE, 1)),
        bulk_action_type::UNFAVORITE => Ok((bulk_action_type::FIELD_FAVORITE, 0)),
        _ => Err(anyhow!("Invalid action")),
    }
}

pub fn bulk_update(filters: Filters, action: u8) -> Result<()> {
    if filters.series_id.is_some() && filters.season.is_none() {
        return Ok(());
    }

    let (field, value) = get_action_params(action)?;

    let query = filters.query.as_deref().unwrap_or("");
    let keywords: Vec<String> = match filters.use_keywords {
        true => query
            .split(" ")
            .map(|f| format!("%{f}%").to_string())
            .collect(),
        false => vec![format!("%{query}%")],
    };

    if filters.view_type == view_type::CATEGORIES
        && filters.group_id.is_none()
        && filters.series_id.is_none()
    {
        return apply_bulk_categories(&filters, field, value, &keywords);
    }

    if filters.view_type == view_type::HIDDEN {
        return apply_bulk_hidden(&filters, field, value, &keywords);
    }

    apply_bulk_channels(&filters, field, value, &keywords)
}

fn apply_bulk_categories(
    filters: &Filters,
    field: &str,
    value: u8,
    keywords: &[String],
) -> Result<()> {
    if field == bulk_action_type::FIELD_FAVORITE {
        return Ok(());
    }

    let sql = get_conn()?;
    let media_types = filters
        .media_types
        .as_ref()
        .context("media types not found")?;

    let mut sql_query = format!(
        r#"
        UPDATE groups
        SET {} = {}
        WHERE ({})
        AND source_id in ({})
        AND (media_type IS NULL OR media_type in ({}))
        "#,
        field,
        value,
        get_keywords_sql(keywords.len()),
        generate_placeholders(filters.source_ids.len()),
        generate_placeholders(media_types.len())
    );

    sql_query += "\nAND hidden = 0";
    sql_query += &country::sql_filter(
        &sql,
        &filters.source_ids,
        media_types,
        filters.country.as_deref(),
        "id",
    )?;

    let mut params: Vec<&dyn rusqlite::ToSql> =
        Vec::with_capacity(keywords.len() + filters.source_ids.len() + media_types.len());
    params.extend(to_to_sql(keywords));
    params.extend(to_to_sql(&filters.source_ids));
    params.extend(to_to_sql(media_types));

    sql.execute(&sql_query, params_from_iter(params))?;
    Ok(())
}

fn apply_bulk_hidden(filters: &Filters, field: &str, value: u8, keywords: &[String]) -> Result<()> {
    let sql = get_conn()?;
    let media_types = match filters.series_id.is_some() {
        true => vec![1],
        false => filters
            .media_types
            .clone()
            .context("media types not found")?,
    };

    let mut params: Vec<&dyn rusqlite::ToSql> = Vec::new();

    let sql_query_channels = format!(
        r#"
        UPDATE channels
        SET {} = {}
        WHERE ({})
        AND media_type IN ({})
        AND source_id IN ({})
        AND url IS NOT NULL
        AND hidden = 1
        "#,
        field,
        value,
        get_keywords_sql(keywords.len()),
        generate_placeholders(media_types.len()),
        generate_placeholders(filters.source_ids.len())
    );
    params.extend(to_to_sql(keywords));
    params.extend(to_to_sql(&media_types));
    params.extend(to_to_sql(&filters.source_ids));

    sql.execute(&sql_query_channels, params_from_iter(params))?;

    if field != bulk_action_type::FIELD_FAVORITE {
        let mut params_groups: Vec<&dyn rusqlite::ToSql> = Vec::new();
        let sql_query_groups = format!(
            r#"
            UPDATE groups
            SET {} = {}
            WHERE ({})
            AND source_id IN ({})
            AND (media_type IS NULL OR media_type IN ({}))
            AND hidden = 1
            "#,
            field,
            value,
            get_keywords_sql(keywords.len()),
            generate_placeholders(filters.source_ids.len()),
            generate_placeholders(media_types.len())
        );
        params_groups.extend(to_to_sql(keywords));
        params_groups.extend(to_to_sql(&filters.source_ids));
        params_groups.extend(to_to_sql(&media_types));
        sql.execute(&sql_query_groups, params_from_iter(params_groups))?;
    }
    Ok(())
}

fn apply_bulk_channels(
    filters: &Filters,
    field: &str,
    value: u8,
    keywords: &[String],
) -> Result<()> {
    let sql = get_conn()?;
    let media_types = match filters.series_id.is_some() {
        true => vec![1],
        false => filters
            .media_types
            .clone()
            .context("media types not found")?,
    };

    let mut sql_query = format!(
        r#"
        UPDATE channels
        SET {} = {}
        WHERE ({})
        AND media_type IN ({})
        AND source_id IN ({})
        AND url IS NOT NULL
        AND hidden = 0"#,
        field,
        value,
        get_keywords_sql(keywords.len()),
        generate_placeholders(media_types.len()),
        generate_placeholders(filters.source_ids.len()),
    );

    if filters.view_type == view_type::FAVORITES && filters.series_id.is_none() {
        sql_query += "\nAND favorite = 1";
    }

    if filters.series_id.is_some() {
        sql_query += "\nAND series_id = ?";
    } else if filters.group_id.is_some() {
        sql_query += "\nAND group_id = ?";
    } else {
        sql_query += &country::sql_filter(
            &sql,
            &filters.source_ids,
            &media_types,
            filters.country.as_deref(),
            "group_id",
        )?;
    }
    if filters.season.is_some() {
        sql_query += "\nAND season_id = ?";
    }

    if filters.view_type == view_type::HISTORY {
        sql_query += "\nAND last_watched IS NOT NULL";
    }

    let mut params: Vec<&dyn rusqlite::ToSql> =
        Vec::with_capacity(media_types.len() + filters.source_ids.len() + keywords.len() + 3);
    params.extend(to_to_sql(keywords));
    params.extend(to_to_sql(&media_types));
    params.extend(to_to_sql(&filters.source_ids));
    if let Some(ref series_id) = filters.series_id {
        params.push(series_id);
    } else if let Some(ref group) = filters.group_id {
        params.push(group);
    }
    if let Some(ref season) = filters.season {
        params.push(season);
    }

    sql.execute(&sql_query, params_from_iter(params))?;
    Ok(())
}

fn search_hidden(filters: Filters) -> Result<Vec<Channel>> {
    let sql = get_conn()?;
    let offset: u16 = filters.page as u16 * PAGE_SIZE as u16 - PAGE_SIZE as u16;

    let media_types = match filters.series_id.is_some() {
        true => vec![1],
        false => filters.media_types.clone().unwrap(),
    };

    let query = filters.query.unwrap_or("".to_string());
    let keywords: Vec<String> = match filters.use_keywords {
        true => query
            .split(" ")
            .map(|f| format!("%{f}%").to_string())
            .collect(),
        false => vec![format!("%{query}%")],
    };

    let keywords_sql = get_keywords_sql(keywords.len());
    let media_placeholders = generate_placeholders(media_types.len());
    let source_placeholders = generate_placeholders(filters.source_ids.len());

    let sql_query = format!(
        r#"
        SELECT id, image, name, series_id, source_id, stream_id, tv_archive, url, episode_num, hidden, media_type, NULL as group_id, NULL as season_id, favorite, logo, tmdb, title, lang, uhd
        FROM channels
        WHERE ({})
        AND media_type IN ({})
        AND source_id IN ({})
        AND hidden = 1
        UNION ALL
        SELECT id, image, name, NULL as series_id, source_id, NULL as stream_id, NULL as tv_archive, NULL as url, NULL as episode_num, hidden, 3 as media_type, NULL as group_id, NULL as season_id, 0 as favorite, NULL as logo, NULL as tmdb, NULL as title, NULL as lang, NULL as uhd
        FROM groups
        WHERE ({})
        AND source_id IN ({})
        AND (media_type IS NULL OR media_type IN ({}))
        AND hidden = 1
        ORDER BY name ASC
        LIMIT ?, ?
        "#,
        keywords_sql,
        media_placeholders,
        source_placeholders,
        keywords_sql,
        source_placeholders,
        media_placeholders
    );

    let mut params: Vec<&dyn rusqlite::ToSql> = Vec::new();

    // Channels params
    params.extend(to_to_sql(&keywords));
    params.extend(to_to_sql(&media_types));
    params.extend(to_to_sql(&filters.source_ids));

    // Groups params
    params.extend(to_to_sql(&keywords));
    params.extend(to_to_sql(&filters.source_ids));
    params.extend(to_to_sql(&media_types));

    params.push(&offset);
    params.push(&PAGE_SIZE);

    let channels: Vec<Channel> = sql
        .prepare(&sql_query)?
        .query_map(params_from_iter(params), row_to_channel)?
        .filter_map(Result::ok)
        .collect();

    Ok(channels)
}

pub(crate) fn to_to_sql<T: rusqlite::ToSql>(values: &[T]) -> Vec<&dyn rusqlite::ToSql> {
    values.iter().map(|x| x as &dyn rusqlite::ToSql).collect()
}

fn get_keywords_sql(size: usize) -> String {
    std::iter::repeat("name LIKE ?")
        .take(size)
        .collect::<Vec<_>>()
        .join(" AND ")
}

pub(crate) fn generate_placeholders(size: usize) -> String {
    std::iter::repeat("?")
        .take(size)
        .collect::<Vec<_>>()
        .join(",")
}

pub fn series_has_episodes(series_id: u64, source_id: i64) -> Result<bool> {
    let sql = get_conn()?;
    let series_exists = sql
        .query_row(
            r#"
      SELECT 1
      FROM channels
      WHERE series_id = ? AND source_id = ?
      LIMIT 1
    "#,
            params![series_id, source_id],
            |row| row.get::<_, u8>(0),
        )
        .optional()?
        .is_some();
    Ok(series_exists)
}

fn to_sql_like(query: Option<String>) -> String {
    query.map(|x| format!("%{x}%")).unwrap_or("%".to_string())
}

pub fn search_group(filters: Filters) -> Result<Vec<Channel>> {
    let sql = get_conn()?;
    let offset: u16 = filters.page as u16 * PAGE_SIZE as u16 - PAGE_SIZE as u16;
    let query = filters.query.unwrap_or("".to_string());
    let media_types = filters.media_types.context("no media types")?;
    let keywords: Vec<String> = match filters.use_keywords {
        true => query
            .split(" ")
            .map(|f| format!("%{f}%").to_string())
            .collect(),
        false => vec![format!("%{query}%")],
    };
    let mut params: Vec<&dyn rusqlite::ToSql> = Vec::with_capacity(2 + filters.source_ids.len());
    let mut sql_query = format!(
        r#"
        SELECT *
        FROM groups
        WHERE ({})
        AND source_id in ({})
        AND (media_type IS NULL OR media_type in ({}))
    "#,
        get_keywords_sql(keywords.len()),
        generate_placeholders(filters.source_ids.len()),
        generate_placeholders(media_types.len())
    );
    sql_query += "\nAND hidden = 0";
    sql_query += &country::sql_filter(
        &sql,
        &filters.source_ids,
        &media_types,
        filters.country.as_deref(),
        "id",
    )?;
    if filters.sort != sort_type::PROVIDER {
        let order = match filters.sort {
            sort_type::ALPHABETICAL_ASC => "ASC",
            sort_type::ALPHABETICAL_DESC => "DESC",
            _ => "ASC",
        };
        sql_query += &format!("\nORDER BY name {}", order);
    }
    sql_query += "\nLIMIT ?, ?";
    params.extend(to_to_sql(&keywords));
    params.extend(to_to_sql(&filters.source_ids));
    params.extend(to_to_sql(&media_types));
    params.push(&offset);
    params.push(&PAGE_SIZE);
    let channels: Vec<Channel> = sql
        .prepare(&sql_query)?
        .query_map(params_from_iter(params), row_to_group)?
        .filter_map(Result::ok)
        .collect();
    Ok(channels)
}

fn row_to_group(row: &Row) -> std::result::Result<Channel, rusqlite::Error> {
    let channel = Channel {
        id: row.get("id")?,
        name: row.get("name")?,
        group: None,
        image: row.get("image")?,
        media_type: media_type::GROUP,
        url: None,
        series_id: None,
        group_id: None,
        favorite: false,
        source_id: row.get("source_id")?,
        stream_id: None,
        tv_archive: None,
        season_id: None,
        episode_num: None,
        hidden: row.get("hidden")?,
        logo: None,
        ..Default::default()
    };
    Ok(channel)
}

pub(crate) fn row_to_channel(row: &Row) -> std::result::Result<Channel, rusqlite::Error> {
    let channel = Channel {
        id: row.get("id")?,
        name: row.get("name")?,
        group_id: row.get("group_id")?,
        image: row.get("image")?,
        media_type: row.get("media_type")?,
        source_id: row.get("source_id")?,
        url: row.get("url")?,
        favorite: row.get("favorite")?,
        episode_num: row.get("episode_num")?,
        series_id: None,
        group: None,
        stream_id: row.get("stream_id")?,
        tv_archive: row.get("tv_archive")?,
        season_id: row.get("season_id")?,
        hidden: row.get("hidden")?,
        logo: row.get("logo")?,
        tmdb: row.get("tmdb")?,
        title: row.get("title")?,
        lang: row.get("lang")?,
        uhd: row.get("uhd")?,
        ..Default::default()
    };
    Ok(channel)
}

// foreign_keys is not enabled, so ON DELETE CASCADE never fires: headers must be removed by hand
// or they get attached to new channels reusing the same rowid.
pub fn delete_channel_headers_by_source(tx: &Transaction, source_id: i64) -> Result<()> {
    tx.execute(
        r#"
        DELETE FROM channel_http_headers
        WHERE channel_id IN (SELECT id FROM channels WHERE source_id = ?)
    "#,
        params![source_id],
    )?;
    Ok(())
}

pub fn delete_channels_by_source(tx: &Transaction, source_id: i64) -> Result<()> {
    tx.execute(
        r#"
        DELETE FROM channels
        WHERE source_id = ?
    "#,
        params![source_id.to_string()],
    )?;
    Ok(())
}

pub fn delete_seasons_by_source(tx: &Transaction, source_id: i64) -> Result<()> {
    tx.execute(
        r#"
        DELETE FROM seasons
        WHERE source_id = ?
    "#,
        params![source_id],
    )?;
    Ok(())
}

pub fn delete_groups_by_source(tx: &Transaction, source_id: i64) -> Result<()> {
    tx.execute(
        r#"
        DELETE FROM groups
        WHERE source_id = ?
    "#,
        params!(source_id),
    )?;
    Ok(())
}

pub fn delete_source(id: i64) -> Result<()> {
    do_tx(|tx| {
        delete_channel_headers_by_source(tx, id)?;
        delete_channels_by_source(tx, id)?;
        delete_groups_by_source(tx, id)?;
        delete_seasons_by_source(tx, id)?;
        let count = tx.execute(
            r#"
            DELETE FROM sources
            WHERE id = ?;
        "#,
            params![id],
        )?;
        if count != 1 {
            return Err(anyhow!("No sources were deleted"));
        }
        Ok(())
    })?;
    get_conn()?.execute("ANALYZE;", params![])?;
    Ok(())
}

pub fn get_channel_count_by_source(id: i64) -> Result<u64> {
    let sql = get_conn()?;
    let count = sql.query_row(
        "SELECT COUNT(*) FROM channels WHERE source_id = ?",
        params![id],
        |row| row.get::<_, u64>(0),
    )?;
    Ok(count)
}

pub fn source_name_exists(name: &str) -> Result<bool> {
    let sql = get_conn()?;
    Ok(sql
        .query_row(
            r#"
    SELECT 1
    FROM sources
    WHERE name = ?1
    "#,
            [name],
            |row| row.get::<_, u8>(0),
        )
        .optional()?
        .is_some())
}

pub fn favorite_channel(channel_id: i64, favorite: bool) -> Result<()> {
    let sql = get_conn()?;
    sql.execute(
        r#"
        UPDATE channels
        SET favorite = ?1
        WHERE id = ?2
    "#,
        params![favorite, channel_id],
    )?;
    Ok(())
}

pub fn hide_channel(channel_id: i64, hidden: bool) -> Result<()> {
    let sql = get_conn()?;
    sql.execute(
        r#"
        UPDATE channels
        SET hidden = ?1
        WHERE id = ?2
    "#,
        params![hidden, channel_id],
    )?;
    Ok(())
}

/// Every visible version of one title (same filters as the grid, plus the tmdb id), in
/// provider order, ungrouped and unpaginated. `has_preferred` flags the versions whose
/// language satisfies the preferred one.
fn get_versions_on(conn: &rusqlite::Connection, filters: Filters, tmdb: i64) -> Result<Vec<Channel>> {
    let media_types = filters.media_types.clone().context("no media types")?;
    let (conditions, mut params) = channel_conditions(conn, &filters, &media_types)?;
    params.push(Box::new(tmdb));
    let preferred = filters.preferred_version.as_deref().unwrap_or("");
    let channels = conn
        .prepare(&format!(
            "SELECT *, (SELECT name FROM groups WHERE groups.id = channels.group_id) AS group_name
             FROM channels\nWHERE {conditions}\nAND tmdb = ?\nORDER BY id"
        ))?
        .query_map(params_from_iter(params), |row| {
            Ok(Channel { group: row.get("group_name")?, ..row_to_channel(row)? })
        })?
        .filter_map(Result::ok)
        .map(|c| Channel {
            has_preferred: Some(versions::satisfies(preferred, c.lang.as_deref().unwrap_or(""))),
            ..c
        })
        .collect();
    Ok(channels)
}

pub fn get_versions(filters: Filters, tmdb: i64) -> Result<Vec<Channel>> {
    let conn = get_conn()?;
    get_versions_on(&conn, filters, tmdb)
}

pub fn hide_channels(ids: &[i64]) -> Result<()> {
    let conn = get_conn()?;
    hide_channels_on(&conn, ids)
}

fn hide_channels_on(conn: &rusqlite::Connection, ids: &[i64]) -> Result<()> {
    if ids.is_empty() {
        return Ok(());
    }
    conn.execute(
        &format!(
            "UPDATE channels SET hidden = 1 WHERE id IN ({})",
            generate_placeholders(ids.len())
        ),
        params_from_iter(ids),
    )?;
    Ok(())
}

pub fn hide_group(group_id: i64, hidden: bool) -> Result<()> {
    let sql = get_conn()?;
    sql.execute(
        r#"
        UPDATE groups
        SET hidden = ?1
        WHERE id = ?2
    "#,
        params![hidden, group_id],
    )?;
    Ok(())
}

pub fn remove_last_watched(channel_id: i64) -> Result<()> {
    let sql = get_conn()?;
    sql.execute(
        r#"
        UPDATE channels
        SET last_watched = NULL
        WHERE id = ?1
    "#,
        params![channel_id],
    )?;
    Ok(())
}

pub fn get_sources() -> Result<Vec<Source>> {
    let sql = get_conn()?;
    let sources: Vec<Source> = sql
        .prepare("SELECT * FROM sources")?
        .query_map([], row_to_source)?
        .filter_map(Result::ok)
        .collect();
    Ok(sources)
}

pub fn get_sources_by_type(source_type: u8) -> Result<Vec<Source>> {
    let sql = get_conn()?;
    let sources: Vec<Source> = sql
        .prepare("SELECT * FROM sources WHERE source_type = ?")?
        .query_map([source_type], row_to_source)?
        .filter_map(Result::ok)
        .collect();
    Ok(sources)
}

pub fn get_enabled_sources() -> Result<Vec<Source>> {
    let sql = get_conn()?;
    let sources: Vec<Source> = sql
        .prepare("SELECT * FROM sources WHERE enabled = 1")?
        .query_map([], row_to_source)?
        .filter_map(Result::ok)
        .collect();
    Ok(sources)
}

fn row_to_source(row: &Row) -> std::result::Result<Source, rusqlite::Error> {
    Ok(Source {
        id: row.get("id")?,
        name: row.get("name")?,
        username: row.get("username")?,
        password: row.get("password")?,
        url: row.get("url")?,
        source_type: row.get("source_type")?,
        url_origin: None,
        enabled: row.get("enabled")?,
        use_tvg_id: row.get("use_tvg_id")?,
        user_agent: row.get("user_agent")?,
        max_streams: row.get("max_streams")?,
        stream_user_agent: row.get("stream_user_agent")?,
        last_updated: row.get("last_updated")?,
    })
}

pub fn get_source_from_id(source_id: i64) -> Result<Source> {
    let sql = get_conn()?;
    Ok(sql.query_row(
        r#"
    SELECT * FROM sources where id = ?"#,
        [source_id],
        row_to_source,
    )?)
}

pub fn set_source_enabled(value: bool, source_id: i64) -> Result<()> {
    let sql = get_conn()?;
    sql.execute(
        r#"
        UPDATE sources
        SET enabled = ?
        WHERE id = ?
    "#,
        params![value, source_id],
    )?;
    Ok(())
}

pub fn add_custom_channel(tx: &Transaction, mut channel: CustomChannel) -> Result<()> {
    // '' = never matched against iptv-org: the user's own image is shown instead
    channel.data.logo = Some(String::new());
    insert_channel(tx, channel.data)?;
    if let Some(mut headers) = channel.headers {
        if channel_headers_empty(&headers) {
            return Ok(());
        }
        headers.channel_id = Some(tx.last_insert_rowid());
        insert_channel_headers(tx, headers)?;
    }
    Ok(())
}

fn channel_headers_empty(headers: &ChannelHttpHeaders) -> bool {
    return headers.ignore_ssl.is_none()
        && headers.http_origin.is_none()
        && headers.referrer.is_none()
        && headers.user_agent.is_none();
}

pub fn get_custom_source(name: String) -> Source {
    Source {
        id: None,
        name: name.to_string(),
        enabled: true,
        username: None,
        password: None,
        source_type: source_type::CUSTOM,
        url: None,
        url_origin: None,
        use_tvg_id: None,
        user_agent: None,
        max_streams: None,
        stream_user_agent: None,
        last_updated: None,
    }
}

pub fn edit_custom_channel(channel: CustomChannel) -> Result<()> {
    let mut sql = get_conn()?;
    let tx = sql.transaction()?;
    match edit_custom_channel_tx(channel, &tx) {
        Ok(_) => {
            tx.commit()?;
            Ok(())
        }
        Err(e) => {
            tx.rollback().unwrap_or_else(|e| log(format!("{:?}", e)));
            return Err(e);
        }
    }
}

fn edit_custom_channel_tx(channel: CustomChannel, tx: &Transaction) -> Result<()> {
    tx.execute(
        r#"
        UPDATE channels
        SET name = ?, image = ?, url = ?, media_type = ?, group_id = ?, logo = ''
        WHERE id = ?
    "#,
        params![
            channel.data.name,
            channel.data.image,
            channel.data.url,
            channel.data.media_type,
            channel.data.group_id,
            channel.data.id
        ],
    )?;
    if let Some(mut headers) = channel.headers {
        headers.channel_id = channel.data.id;
        tx.execute(
            r#"
            INSERT INTO channel_http_headers (referrer, user_agent, http_origin, ignore_ssl, channel_id)
            VALUES (?1, ?2, ?3, ?4, ?5)
            ON CONFLICT(channel_id) DO UPDATE SET
                referrer = ?1,
                user_agent = ?2,
                http_origin = ?3,
                ignore_ssl = ?4
        "#,
            params![
                headers.referrer,
                headers.user_agent,
                headers.http_origin,
                headers.ignore_ssl,
                headers.channel_id
            ],
        )?;
    } else {
        tx.execute(
            "DELETE FROM channel_http_headers WHERE channel_id = ?",
            params![channel.data.id],
        )?;
    }
    Ok(())
}

pub fn delete_custom_channel(id: i64) -> Result<()> {
    do_tx(|tx| {
        tx.execute(
            "DELETE FROM channel_http_headers WHERE channel_id = ?",
            params![id],
        )?;
        tx.execute("DELETE FROM channels WHERE id = ?", params![id])?;
        Ok(())
    })
}

pub fn group_exists(name: &str, source_id: i64) -> Result<bool> {
    let sql = get_conn()?;
    Ok(sql
        .query_row(
            r#"
            SELECT 1
            FROM groups
            WHERE name = ? AND source_id = ?
        "#,
            params![name, source_id],
            |row| row.get::<_, u8>(0),
        )
        .optional()?
        .is_some())
}

pub fn channel_exists(name: &str, url: &str, source_id: i64) -> Result<bool> {
    let sql = get_conn()?;
    Ok(sql
        .query_row(
            r#"
            SELECT 1
            FROM channels
            WHERE name = ? AND source_id = ? AND url = ?
        "#,
            params![name, source_id, url],
            |row| row.get::<_, u8>(0),
        )
        .optional()?
        .is_some())
}

pub fn add_custom_group(tx: &Transaction, group: Group) -> Result<i64> {
    tx.execute(
        r#"
        INSERT INTO groups (name, image, source_id)
        VALUES (?, ?, ?)
    "#,
        params!(group.name, group.image, group.source_id),
    )?;
    Ok(tx.last_insert_rowid())
}

pub fn group_auto_complete(query: Option<String>, source_id: i64) -> Result<Vec<IdName>> {
    let sql = get_conn()?;
    let groups = sql
        .prepare(
            r#"
        SELECT id, name
        FROM groups
        WHERE name LIKE ?
        AND source_id = ?
    "#,
        )?
        .query_map(params![to_sql_like(query), source_id], row_to_id_name)?
        .filter_map(Result::ok)
        .collect();
    Ok(groups)
}

fn row_to_id_name(row: &Row) -> Result<IdName, rusqlite::Error> {
    Ok(IdName {
        id: row.get("id")?,
        name: row.get("name")?,
    })
}

pub fn edit_custom_group(group: Group) -> Result<()> {
    let sql = get_conn()?;
    sql.execute(
        r#"
        UPDATE groups
        SET name = ?, image = ?
        WHERE id = ?
    "#,
        params![group.name, group.image, group.id],
    )?;
    Ok(())
}

fn get_group_by_id(id: i64) -> Result<Option<Group>> {
    let sql = get_conn()?;
    let group: Option<Group> = sql
        .query_row(
            "SELECT * FROM groups WHERE id = ?",
            params![id],
            row_to_custom_group,
        )
        .optional()?;
    Ok(group)
}

fn row_to_custom_group(row: &Row) -> Result<Group, rusqlite::Error> {
    Ok(Group {
        id: row.get("id")?,
        name: row.get("name")?,
        image: row.get("image")?,
        source_id: row.get("source_id")?,
        hidden: row.get("hidden")?,
    })
}

pub fn get_custom_channel_extra_data(
    id: i64,
    group_id: Option<i64>,
) -> Result<CustomChannelExtraData> {
    Ok(CustomChannelExtraData {
        headers: get_channel_headers_by_id(id)?,
        group: match group_id {
            None => None,
            Some(group) => get_group_by_id(group)?,
        },
    })
}

pub fn delete_custom_group(id: i64, new_id: Option<i64>, do_channels_update: bool) -> Result<()> {
    let sql = get_conn()?;
    if do_channels_update {
        sql.execute(
            r#"
        UPDATE channels
        SET group_id = ?
        WHERE group_id = ?
    "#,
            params![new_id, id],
        )?;
    }
    sql.execute(
        r#"
        DELETE FROM groups
        WHERE id = ?
    "#,
        params![id],
    )?;
    Ok(())
}

pub fn group_not_empty(id: i64) -> Result<bool> {
    let sql = get_conn()?;
    Ok(sql
        .query_row(
            r#"
                SELECT 1
                FROM channels
                WHERE group_id = ?
            "#,
            params![id],
            |row| row.get::<_, u8>(0),
        )
        .optional()?
        .is_some())
}

pub fn get_custom_channels(group_id: Option<i64>, source_id: i64) -> Result<Vec<CustomChannel>> {
    let sql = get_conn()?;
    let mut sql_query = r#"
        SELECT c.name, c.image, c.url, c.media_type, ch.referrer, ch.user_agent, ch.http_origin, ch.ignore_ssl
        FROM channels c
        LEFT JOIN channel_http_headers ch on ch.channel_id = c.id
        WHERE source_id = ?
    "#.to_string();
    let mut params: Vec<i64> = Vec::with_capacity(2);
    params.push(source_id);
    if let Some(id) = group_id {
        sql_query.push_str("\nAND group_id = ?");
        params.push(id);
    } else {
        sql_query.push_str("\nAND group_id IS NULL");
    }
    let result = sql
        .prepare(&sql_query)?
        .query_map(params_from_iter(params), row_to_custom_channel)?
        .filter_map(Result::ok)
        .collect();
    Ok(result)
}

fn row_to_custom_channel(row: &Row) -> Result<CustomChannel, rusqlite::Error> {
    Ok(CustomChannel {
        data: Channel {
            name: row.get("name")?,
            image: row.get("image")?,
            url: row.get("url")?,
            media_type: row.get("media_type")?,
            favorite: false,
            group_id: None,
            group: None,
            id: None,
            series_id: None,
            source_id: None,
            stream_id: None,
            tv_archive: None,
            season_id: None,
            episode_num: None,
            hidden: Some(false),
            logo: None,
            ..Default::default()
        },
        headers: Some(ChannelHttpHeaders {
            http_origin: row.get("http_origin")?,
            ignore_ssl: row.get("ignore_ssl")?,
            referrer: row.get("referrer")?,
            user_agent: row.get("user_agent")?,
            channel_id: None,
            id: None,
        }),
    })
}

fn get_groups_by_source_id(id: i64) -> Result<Vec<Group>> {
    let sql = get_conn()?;
    let result = sql
        .prepare(
            r#"
        SELECT *
        FROM groups
        WHERE source_id = ?
    "#,
        )?
        .query_map(params![id], row_to_custom_group)?
        .filter_map(Result::ok)
        .collect();
    Ok(result)
}

pub fn get_custom_groups(source_id: i64) -> Result<Vec<ExportedGroup>> {
    let groups = get_groups_by_source_id(source_id)?;
    let mut export: Vec<ExportedGroup> = Vec::new();
    for group in groups {
        export.push(ExportedGroup {
            group: Group {
                name: group.name,
                image: group.image,
                source_id: None,
                id: None,
                hidden: Some(false),
            },
            channels: get_custom_channels(group.id, source_id)?,
        });
    }
    Ok(export)
}

pub fn do_tx<F, T>(f: F) -> Result<T>
where
    F: FnOnce(&Transaction) -> Result<T>,
{
    let mut sql = get_conn()?;
    let tx = sql.transaction()?;
    let result = f(&tx)?;
    tx.commit()?;
    Ok(result)
}

pub fn update_source(source: Source) -> Result<()> {
    let sql = get_conn()?;
    sql.execute(
        r#"
        UPDATE sources
        SET username = ?, password = ?, url = ?, use_tvg_id = ?, user_agent = ?, max_streams = ?, stream_user_agent = ?
        WHERE id = ?"#,
        params![
            source.username,
            source.password,
            source.url,
            source.use_tvg_id,
            source.user_agent,
            source.max_streams,
            source.stream_user_agent,
            source.id
        ],
    )?;
    Ok(())
}

pub fn wipe(tx: &Transaction, id: i64) -> Result<()> {
    delete_seasons_by_source(tx, id)?;
    delete_channel_headers_by_source(tx, id)?;
    delete_channels_by_source(tx, id)?;
    delete_groups_by_source(tx, id)?;
    Ok(())
}

pub fn clean_epgs() -> Result<()> {
    let sql = get_conn()?;
    sql.execute_batch(
        r#"
          DELETE FROM epg
          WHERE start_timestamp < strftime('%s', 'now')
        "#,
    )?;
    Ok(())
}

pub fn add_epg(epg: EPGNotify) -> Result<()> {
    let sql = get_conn()?;
    sql.execute(
        "INSERT INTO epg (epg_id, channel_name, title, start_timestamp) VALUES (?,?,?,?)",
        params![epg.epg_id, epg.channel_name, epg.title, epg.start_timestamp],
    )?;
    Ok(())
}

pub fn remove_epg(epg_id: String) -> Result<()> {
    let sql = get_conn()?;
    sql.execute("DELETE FROM epg WHERE epg_id = ?", params![epg_id])?;
    Ok(())
}

pub fn get_epgs() -> Result<Vec<EPGNotify>> {
    let sql = get_conn()?;
    let epgs = sql
        .prepare("SELECT * FROM epg")?
        .query_map(params![], row_to_epg)?
        .filter_map(Result::ok)
        .collect();
    Ok(epgs)
}

pub fn get_epg_ids() -> Result<Vec<String>> {
    let sql = get_conn()?;
    let epgs = sql
        .prepare("SELECT epg_id FROM epg")?
        .query_map(params![], |row| row.get::<_, String>(0))?
        .filter_map(Result::ok)
        .collect();
    Ok(epgs)
}

fn row_to_epg(row: &Row) -> Result<EPGNotify, rusqlite::Error> {
    Ok(EPGNotify {
        epg_id: row.get("epg_id")?,
        channel_name: row.get("channel_name")?,
        start_timestamp: row.get("start_timestamp")?,
        title: row.get("title")?,
    })
}

pub fn get_preserve(tx: &Transaction, source_id: i64) -> Result<Vec<ChannelPreserve>> {
    let mut channels: Vec<ChannelPreserve> = tx
        .prepare(
            r#"
              SELECT c.name, c.favorite, c.last_watched, c.hidden, c.url, g.name AS group_name
              FROM channels c
              LEFT JOIN groups g ON g.id = c.group_id
              WHERE (c.favorite = 1 OR c.last_watched IS NOT NULL OR c.hidden = 1)
              AND c.series_id IS NULL
              AND c.source_id = ?
            "#,
        )?
        .query_map(params![source_id], row_to_channel_preserve)?
        .filter_map(Result::ok)
        .collect();

    let groups: Vec<ChannelPreserve> = tx
        .prepare(
            r#"
              SELECT name, hidden
              FROM groups
              WHERE hidden = 1
              AND source_id = ?
            "#,
        )?
        .query_map(params![source_id], row_to_group_preserve)?
        .filter_map(Result::ok)
        .collect();

    channels.extend(groups);
    Ok(channels)
}

fn row_to_channel_preserve(row: &Row) -> Result<ChannelPreserve, rusqlite::Error> {
    Ok(ChannelPreserve {
        name: row.get("name")?,
        favorite: row.get("favorite")?,
        last_watched: row.get("last_watched")?,
        hidden: row.get("hidden")?,
        is_group: false,
        url: row.get("url")?,
        group: row.get("group_name")?,
    })
}

fn row_to_group_preserve(row: &Row) -> Result<ChannelPreserve, rusqlite::Error> {
    Ok(ChannelPreserve {
        name: row.get("name")?,
        hidden: row.get("hidden")?,
        favorite: false,
        last_watched: None,
        is_group: true,
        url: None,
        group: None,
    })
}

pub fn restore_preserve(
    tx: &Transaction,
    source_id: i64,
    preserve: Vec<ChannelPreserve>,
) -> Result<()> {
    for item in preserve {
        if item.is_group {
            tx.execute(
                r#"
                  UPDATE groups
                  SET hidden = ?
                  WHERE name = ?
                  AND source_id = ?
                "#,
                params![item.hidden, item.name, source_id],
            )?;
        } else {
            // The same stream first; else one channel of that name, in the same category if
            // possible. Matching every channel of the name would duplicate favorites and history
            // onto the other categories listing it
            let same_stream = tx.execute(
                r#"
                  UPDATE channels
                  SET favorite = ?, last_watched = ?, hidden = ?
                  WHERE name = ?
                  AND source_id = ?
                  AND url = ?
                "#,
                params![
                    item.favorite,
                    item.last_watched,
                    item.hidden,
                    item.name,
                    source_id,
                    item.url
                ],
            )?;
            if same_stream == 0 {
                tx.execute(
                    r#"
                      UPDATE channels
                      SET favorite = ?, last_watched = ?, hidden = ?
                      WHERE id = (
                        SELECT c.id FROM channels c
                        LEFT JOIN groups g ON g.id = c.group_id
                        WHERE c.name = ? AND c.source_id = ? AND c.series_id IS NULL
                        ORDER BY (g.name IS ?) DESC, c.id
                        LIMIT 1
                      )
                    "#,
                    params![
                        item.favorite,
                        item.last_watched,
                        item.hidden,
                        item.name,
                        source_id,
                        item.group
                    ],
                )?;
            }
        }
    }
    Ok(())
}

pub fn analyze(tx: &Transaction) -> Result<()> {
    tx.execute("ANALYZE;", params![])?;
    Ok(())
}

pub fn add_last_watched(id: i64) -> Result<()> {
    let sql = get_conn()?;
    sql.execute(
        r#"
          UPDATE channels
          SET last_watched = strftime('%s', 'now')
          WHERE id = ?
        "#,
        params![id],
    )?;
    sql.execute(
        r#"
		  UPDATE channels
          SET last_watched = NULL
          WHERE last_watched IS NOT NULL
		  AND id NOT IN (
				SELECT id
				FROM channels
				WHERE last_watched IS NOT NULL
				ORDER BY last_watched DESC
				LIMIT 36
		  )
        "#,
        params![],
    )?;
    Ok(())
}

pub fn clear_history() -> Result<()> {
    let sql = get_conn()?;
    sql.execute(
        r#"
          UPDATE channels
          SET last_watched = NULL
          WHERE last_watched IS NOT NULL
        "#,
        params![],
    )?;
    Ok(())
}

pub fn find_all_episodes_after(channel: &Channel) -> Result<Vec<String>> {
    let sql = get_conn()?;
    Ok(sql
        .prepare(
            r#"
        SELECT url FROM channels
        WHERE season_id = ?
        AND episode_num > ?
        ORDER BY episode_num
      "#,
        )?
        .query_map(params![channel.season_id, channel.episode_num], |row| {
            row.get::<_, String>(0)
        })?
        .filter_map(Result::ok)
        .collect())
}

pub fn update_source_last_updated(source_id: i64) -> Result<()> {
    let sql = get_conn()?;
    sql.execute(
        "UPDATE sources SET last_updated = ? WHERE id = ?",
        params![chrono::Utc::now().timestamp(), source_id],
    )?;
    Ok(())
}

pub fn live_channels_without_logo(conn: &rusqlite::Connection) -> Result<Vec<(i64, String)>> {
    let mut stmt =
        conn.prepare(
        "SELECT id, name FROM channels WHERE media_type = 0 AND logo IS NULL
         AND (source_id IS NULL OR source_id NOT IN (SELECT id FROM sources WHERE source_type = 3))",
    )?;
    let rows = stmt
        .query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

/// Rows are (id, name as read, logo). Guarded so a row whose id was reused by another
/// channel, or that already got a logo, is left untouched.
pub fn set_logos(tx: &Transaction, rows: &[(i64, String, String)]) -> Result<()> {
    let mut stmt = tx.prepare(
        "UPDATE channels SET logo = ?1 WHERE id = ?2 AND name = ?3 AND logo IS NULL AND media_type = 0",
    )?;
    for (id, name, logo) in rows {
        stmt.execute(params![logo, id, name])?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite::Connection;

    #[test]
    fn restore_keeps_state_on_one_channel_of_a_shared_name() {
        let mut conn = Connection::open_in_memory().unwrap();
        create_structure_on(&conn).unwrap();
        migrations().to_latest(&mut conn).unwrap();
        conn.execute_batch(
            "INSERT INTO sources (id, name, source_type) VALUES (1, 's', 1);
            INSERT INTO groups (id, name, source_id) VALUES (1, 'SPORT', 1), (2, 'UHD', 1);",
        )
        .unwrap();
        let load = |conn: &Connection, urls: [&str; 2]| {
            conn.execute("DELETE FROM channels", []).unwrap();
            for (group, url) in [(1, urls[0]), (2, urls[1])] {
                conn.execute(
                    "INSERT INTO channels (name, url, group_id, source_id, media_type) VALUES ('FOOT', ?, ?, 1, 0)",
                    params![url, group],
                )
                .unwrap();
            }
        };
        let watched = |conn: &Connection| -> Vec<(String, bool)> {
            conn.prepare("SELECT url, last_watched IS NOT NULL OR COALESCE(favorite, 0) = 1 FROM channels ORDER BY group_id")
                .unwrap()
                .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
                .unwrap()
                .map(Result::unwrap)
                .collect()
        };
        load(&conn, ["a", "b"]);
        conn.execute("UPDATE channels SET last_watched = 5, favorite = 1 WHERE url = 'b'", []).unwrap();
        let refresh = |conn: &mut Connection, urls: [&str; 2]| {
            let tx = conn.transaction().unwrap();
            let preserve = get_preserve(&tx, 1).unwrap();
            load(&tx, urls);
            restore_preserve(&tx, 1, preserve).unwrap();
            tx.commit().unwrap();
        };
        refresh(&mut conn, ["a", "b"]);
        assert_eq!(watched(&conn), vec![("a".into(), false), ("b".into(), true)]);
        // New stream urls: the category decides
        refresh(&mut conn, ["a2", "b2"]);
        assert_eq!(watched(&conn), vec![("a2".into(), false), ("b2".into(), true)]);
    }

    #[test]
    fn insert_channel_annotates_vod() {
        let mut conn = Connection::open_in_memory().unwrap();
        create_structure_on(&conn).unwrap();
        migrations().to_latest(&mut conn).unwrap();
        conn.execute(
            "INSERT INTO sources (id, name, source_type) VALUES (1, 's', 1)",
            [],
        )
        .unwrap();
        let tx = conn.transaction().unwrap();
        let base = Channel {
            url: Some("http://x/1".into()),
            source_id: Some(1),
            ..Default::default()
        };
        insert_channel(
            &tx,
            Channel {
                name: "FR -4K Dune - 2021-4k".into(),
                group: Some("|FR| ✪ MY CANAL".into()),
                media_type: 1,
                tmdb: Some(438631),
                ..base.clone()
            },
        )
        .unwrap();
        insert_channel(
            &tx,
            Channel {
                name: "FR -4K Dune - 2021-4k".into(),
                url: Some("http://x/2".into()),
                media_type: 0,
                ..base
            },
        )
        .unwrap();
        tx.commit().unwrap();
        let mut stmt = conn
            .prepare("SELECT * FROM channels ORDER BY media_type DESC")
            .unwrap();
        let rows: Vec<Channel> = stmt
            .query_map([], row_to_channel)
            .unwrap()
            .map(|r| r.unwrap())
            .collect();
        assert_eq!(rows[0].tmdb, Some(438631));
        assert_eq!(rows[0].title.as_deref(), Some("Dune (2021)"));
        assert_eq!(rows[0].lang.as_deref(), Some("VF"));
        assert_eq!(rows[0].uhd, Some(true));
        assert_eq!(rows[1].title, None);
        assert_eq!(rows[1].lang, None);
        assert_eq!(rows[1].uhd, None);
    }

    #[test]
    fn logo_migration_adds_and_roundtrips_column() {
        let mut conn = Connection::open_in_memory().unwrap();
        create_structure_on(&conn).unwrap();
        migrations().to_latest(&mut conn).unwrap();
        conn.execute(
            "INSERT INTO channels (name, url, media_type, logo) VALUES ('TF1', 'http://x', 0, 'u/tf1')",
            [],
        )
        .unwrap();
        let logo: Option<String> = conn
            .query_row("SELECT logo FROM channels WHERE name = 'TF1'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(logo, Some("u/tf1".to_string()));
    }

    fn mem_db() -> Connection {
        let mut conn = Connection::open_in_memory().unwrap();
        create_structure_on(&conn).unwrap();
        migrations().to_latest(&mut conn).unwrap();
        conn
    }

    fn custom_channel(name: &str, source_id: i64) -> CustomChannel {
        CustomChannel {
            data: Channel {
                id: None,
                name: name.into(),
                url: Some("http://x/1".into()),
                group: None,
                image: Some("http://img".into()),
                media_type: 0,
                source_id: Some(source_id),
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
            },
            headers: None,
        }
    }

    fn logo_of(conn: &Connection, id: i64) -> Option<String> {
        conn.query_row("SELECT logo FROM channels WHERE id = ?1", [id], |r| r.get(0))
            .unwrap()
    }

    #[test]
    fn custom_channels_get_empty_logo_on_add_and_edit() {
        let mut conn = mem_db();
        conn.execute("INSERT INTO sources (id, name, source_type) VALUES (1, 'c', 3)", [])
            .unwrap();
        let tx = conn.transaction().unwrap();
        add_custom_channel(&tx, custom_channel("TF1", 1)).unwrap();
        tx.commit().unwrap();
        assert_eq!(logo_of(&conn, 1), Some(String::new()));
        // a stale logo (e.g. from an earlier version) is reset on edit, renamed or not
        conn.execute("UPDATE channels SET logo = 'u/old' WHERE id = 1", []).unwrap();
        let mut edited = custom_channel("Canal+", 1);
        edited.data.id = Some(1);
        let tx = conn.transaction().unwrap();
        edit_custom_channel_tx(edited, &tx).unwrap();
        tx.commit().unwrap();
        assert_eq!(logo_of(&conn, 1), Some(String::new()));
    }

    #[test]
    fn backfill_query_ignores_custom_sources() {
        let conn = mem_db();
        conn.execute("INSERT INTO sources (id, name, source_type) VALUES (1, 'c', 3)", []).unwrap();
        conn.execute("INSERT INTO sources (id, name, source_type) VALUES (2, 'x', 2)", []).unwrap();
        for (name, sid) in [("A", 1), ("B", 2)] {
            conn.execute(
                "INSERT INTO channels (name, url, media_type, source_id) VALUES (?1, 'http://x', 0, ?2)",
                rusqlite::params![name, sid],
            )
            .unwrap();
        }
        let pending = live_channels_without_logo(&conn).unwrap();
        assert_eq!(pending, vec![(2, "B".to_string())]);
    }

    #[test]
    fn last_migration_resets_live_logos_and_blanks_custom() {
        let mut conn = Connection::open_in_memory().unwrap();
        create_structure_on(&conn).unwrap();
        let m = migrations();
        m.to_latest(&mut conn).unwrap();
        // rewind to just before the logo reset (the version grouping and sort index migrations
        // come after it)
        conn.execute_batch(
            "DROP INDEX index_channels_tmdb; DROP INDEX index_channels_sort;
             ALTER TABLE channels DROP COLUMN tmdb; ALTER TABLE channels DROP COLUMN title;
             ALTER TABLE channels DROP COLUMN lang; ALTER TABLE channels DROP COLUMN uhd;",
        )
        .unwrap();
        let v: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0)).unwrap();
        conn.execute_batch(&format!("PRAGMA user_version = {}", v - 3)).unwrap();
        conn.execute("INSERT INTO sources (id, name, source_type) VALUES (1, 'c', 3)", []).unwrap();
        conn.execute("INSERT INTO sources (id, name, source_type) VALUES (2, 'x', 2)", []).unwrap();
        for (name, mt, sid, logo) in [
            ("custom", 0, 1, Some("u/c")),
            ("live", 0, 2, Some("u/wrong")),
            ("live-empty", 0, 2, Some("")),
            ("movie", 1, 2, Some("u/movie")),
        ] {
            conn.execute(
                "INSERT INTO channels (name, url, media_type, source_id, logo) VALUES (?1, 'http://x', ?2, ?3, ?4)",
                rusqlite::params![name, mt, sid, logo],
            )
            .unwrap();
        }
        m.to_latest(&mut conn).unwrap();
        assert_eq!(logo_of(&conn, 1), Some(String::new()));
        assert_eq!(logo_of(&conn, 2), None);
        assert_eq!(logo_of(&conn, 3), None);
        assert_eq!(logo_of(&conn, 4), Some("u/movie".to_string()));
    }

    fn grouping_db() -> Connection {
        let conn = mem_db();
        conn.execute_batch(
            "INSERT INTO sources (id, name, source_type) VALUES (1, 's', 1);
             INSERT INTO groups (id, name, source_id, media_type) VALUES (1, '|FR| A', 1, 2), (2, '|EN| B', 1, 2);",
        )
        .unwrap();
        let rows: [(&str, i64, Option<i64>, Option<&str>, u8, u8); 7] = [
            ("Ted Lasso_fr", 1, Some(97546), Some("VF"), 0, 0),
            ("Ted Lasso-fr", 1, Some(97546), Some("VF"), 0, 0),
            ("Ted Lasso_eng", 2, Some(97546), Some("VO EN"), 0, 0),
            ("Solo A", 1, None, None, 0, 0),
            ("Solo B", 1, None, None, 0, 0),
            ("Dune_fr", 1, Some(1), Some("VF"), 1, 0),
            ("Dune_eng", 2, Some(1), Some("VO EN"), 0, 1),
        ];
        for (i, (name, group, tmdb, lang, favorite, hidden)) in rows.into_iter().enumerate() {
            let title = name.split(['_', '-']).next().unwrap();
            conn.execute(
                "INSERT INTO channels (name, url, media_type, source_id, group_id, tmdb, title, lang, favorite, hidden)
                 VALUES (?1, ?2, 2, 1, ?3, ?4, ?5, ?6, ?7, ?8)",
                rusqlite::params![name, format!("http://x/{i}"), group, tmdb, title, lang, favorite, hidden],
            )
            .unwrap();
        }
        conn
    }

    fn series_filters() -> Filters {
        Filters {
            source_ids: vec![1],
            media_types: Some(vec![media_type::SERIE]),
            view_type: view_type::ALL,
            page: 1,
            sort: sort_type::ALPHABETICAL_ASC,
            group_versions: true,
            ..Default::default()
        }
    }

    fn find<'a>(rows: &'a [Channel], name: &str) -> &'a Channel {
        rows.iter()
            .find(|c| c.name.starts_with(name))
            .unwrap_or_else(|| panic!("{name} missing"))
    }

    #[test]
    fn episodes_without_image_use_the_season_then_the_series() {
        let conn = mem_db();
        conn.execute_batch(
            "INSERT INTO sources (id, name, source_type) VALUES (1, 's', 1);
            INSERT INTO seasons (id, name, season_number, series_id, source_id, image)
              VALUES (30, 'Season 1', 1, 77, 1, 'season.jpg'), (31, 'Season 2', 2, 77, 1, '');
            INSERT INTO channels (name, url, image, media_type, source_id) VALUES ('Show', '77', 'show.jpg', 2, 1);
            INSERT INTO channels (name, url, image, media_type, source_id, series_id, season_id, episode_num, hidden, favorite) VALUES
              ('E1', 'u1', NULL, 1, 1, 77, 30, 1, 0, 0),
              ('E2', 'u2', 'own.jpg', 1, 1, 77, 30, 2, 0, 0),
              ('E3', 'u3', '', 1, 1, 77, 31, 1, 0, 0);",
        )
        .unwrap();
        let rows = search_on(
            &conn,
            Filters {
                source_ids: vec![1],
                media_types: Some(vec![media_type::MOVIE]),
                series_id: Some(77),
                page: 1,
                ..Default::default()
            },
        )
        .unwrap();
        let images: Vec<_> = rows.iter().map(|c| (c.name.as_str(), c.image.as_deref())).collect();
        assert_eq!(
            images,
            vec![("E1", Some("season.jpg")), ("E2", Some("own.jpg")), ("E3", Some("show.jpg"))]
        );
    }

    #[test]
    fn ranked_search_follows_the_ranking() {
        let conn = grouping_db();
        // Dune (1) first, an id missing from the catalogue skipped, Ted Lasso grouped
        let rows = search_ranked_on(&conn, series_filters(), &[1, 555, 97546], 10).unwrap();
        let titles: Vec<_> = rows.iter().map(|c| (c.title.clone().unwrap(), c.versions)).collect();
        assert_eq!(titles, vec![("Dune".into(), Some(1)), ("Ted Lasso".into(), Some(3))]);
        let fr = Filters { country: Some("FR".into()), ..series_filters() };
        let rows = search_ranked_on(&conn, fr, &[97546, 1], 1).unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!((rows[0].title.as_deref(), rows[0].versions), (Some("Ted Lasso"), Some(2)));
        assert!(search_ranked_on(&conn, series_filters(), &[], 10).unwrap().is_empty());
    }

    #[test]
    fn grouped_search_merges_by_tmdb() {
        let conn = grouping_db();
        let rows = search_on(&conn, series_filters()).unwrap();
        assert_eq!(rows.len(), 4);
        assert_eq!(find(&rows, "Ted Lasso").versions, Some(3));
        let dune = find(&rows, "Dune");
        assert_eq!(dune.versions, Some(1));
        assert!(dune.favorite);
        assert_eq!(find(&rows, "Solo A").versions, Some(1));
        assert_eq!(find(&rows, "Solo B").versions, Some(1));
        let titles: Vec<_> = rows.iter().map(|c| c.title.clone().unwrap()).collect();
        assert_eq!(titles, ["Dune", "Solo A", "Solo B", "Ted Lasso"]);
    }

    #[test]
    fn get_versions_lists_filtered_versions() {
        let conn = grouping_db();
        let names = |f: Filters, tmdb| -> Vec<String> {
            get_versions_on(&conn, f, tmdb).unwrap().into_iter().map(|c| c.name).collect()
        };
        let fr = Filters { country: Some("FR".into()), ..series_filters() };
        assert_eq!(names(fr, 97546), ["Ted Lasso_fr", "Ted Lasso-fr"]);
        assert_eq!(names(series_filters(), 97546).len(), 3);
        assert_eq!(names(series_filters(), 1), ["Dune_fr"]);
        let rows = get_versions_on(
            &conn,
            Filters { preferred_version: Some("VO".into()), ..series_filters() },
            97546,
        )
        .unwrap();
        for c in &rows {
            assert_eq!(c.has_preferred, Some(c.name == "Ted Lasso_eng"), "{}", c.name);
        }
    }

    #[test]
    fn get_versions_returns_category_name() {
        let conn = grouping_db();
        let rows = get_versions_on(&conn, series_filters(), 97546).unwrap();
        let groups: Vec<_> = rows.iter().map(|c| (c.name.as_str(), c.group.as_deref())).collect();
        assert_eq!(
            groups,
            [("Ted Lasso_fr", Some("|FR| A")), ("Ted Lasso-fr", Some("|FR| A")), ("Ted Lasso_eng", Some("|EN| B"))]
        );
    }

    #[test]
    fn hide_channels_hides_only_given_ids() {
        let conn = grouping_db();
        hide_channels_on(&conn, &[1, 2]).unwrap();
        let rows = search_on(&conn, series_filters()).unwrap();
        assert_eq!(find(&rows, "Ted Lasso").versions, Some(1));
        assert_eq!(find(&rows, "Dune").versions, Some(1));
        assert_eq!(rows.len(), 4);
    }

    #[test]
    fn grouped_search_without_flag_is_unchanged() {
        let conn = grouping_db();
        let rows = search_on(&conn, Filters { group_versions: false, ..series_filters() }).unwrap();
        assert_eq!(rows.len(), 6);
        assert!(rows.iter().all(|c| c.versions.is_none() && c.has_preferred.is_none()));
    }

    #[test]
    fn grouped_search_respects_country() {
        let conn = grouping_db();
        let rows =
            search_on(&conn, Filters { country: Some("FR".into()), ..series_filters() }).unwrap();
        assert_eq!(find(&rows, "Ted Lasso").versions, Some(2));
    }

    #[test]
    fn grouped_search_preferred_flag() {
        let conn = grouping_db();
        let flags = |preferred: Option<&str>| {
            let rows = search_on(
                &conn,
                Filters { preferred_version: preferred.map(String::from), ..series_filters() },
            )
            .unwrap();
            (find(&rows, "Ted Lasso").has_preferred, find(&rows, "Dune").has_preferred)
        };
        assert_eq!(flags(Some("VO")), (Some(true), Some(false)));
        assert_eq!(flags(Some("VF")), (Some(true), Some(true)));
        assert_eq!(flags(None), (Some(false), Some(false)));
    }

    #[test]
    fn grouped_search_paginates_groups() {
        let conn = mem_db();
        conn.execute("INSERT INTO sources (id, name, source_type) VALUES (1, 's', 1)", []).unwrap();
        for i in 0..40 {
            for lang in ["fr", "eng"] {
                conn.execute(
                    "INSERT INTO channels (name, url, media_type, source_id, tmdb, title, favorite)
                     VALUES (?1, ?2, 2, 1, ?3, ?4, 0)",
                    rusqlite::params![
                        format!("Show {i:02}_{lang}"),
                        format!("http://x/{i}/{lang}"),
                        1000 + i,
                        format!("Show {i:02}")
                    ],
                )
                .unwrap();
            }
        }
        for sort in [sort_type::ALPHABETICAL_ASC, sort_type::PROVIDER] {
            let page1 = search_on(&conn, Filters { sort, ..series_filters() }).unwrap();
            let page2 = search_on(&conn, Filters { sort, page: 2, ..series_filters() }).unwrap();
            assert_eq!(page1.len(), 36);
            assert_eq!(page2.len(), 4);
            let all: Vec<_> = page1.iter().chain(&page2).collect();
            assert!(all.iter().all(|c| c.versions == Some(2)));
            let titles: std::collections::HashSet<_> =
                all.iter().map(|c| c.title.clone().unwrap()).collect();
            assert_eq!(titles.len(), 40);
        }
    }

    #[test]
    fn grouped_search_sorts_descending() {
        let conn = grouping_db();
        let rows =
            search_on(&conn, Filters { sort: sort_type::ALPHABETICAL_DESC, ..series_filters() }).unwrap();
        let titles: Vec<_> = rows.iter().map(|c| c.title.clone().unwrap()).collect();
        assert_eq!(titles, ["Ted Lasso", "Solo B", "Solo A", "Dune"]);
        assert_eq!(find(&rows, "Ted Lasso").versions, Some(3));
    }

    #[test]
    fn grouped_category_keeps_movie_and_series_apart() {
        let conn = mem_db();
        conn.execute_batch(
            "INSERT INTO sources (id, name, source_type) VALUES (1, 's', 1);
             INSERT INTO groups (id, name, source_id, media_type) VALUES (1, 'Mixed', 1, 1);",
        )
        .unwrap();
        for (i, (name, media)) in [("Dune_fr", 1), ("Dune_eng", 1), ("Dune serie", 2)].into_iter().enumerate() {
            conn.execute(
                "INSERT INTO channels (name, url, media_type, source_id, group_id, tmdb, title, favorite)
                 VALUES (?1, ?2, ?3, 1, 1, 438631, 'Dune', 0)",
                rusqlite::params![name, format!("http://x/{i}"), media],
            )
            .unwrap();
        }
        let rows = search_on(
            &conn,
            Filters {
                media_types: Some(vec![media_type::MOVIE, media_type::SERIE]),
                group_id: Some(1),
                ..series_filters()
            },
        )
        .unwrap();
        let cards: Vec<_> = rows.iter().map(|c| (c.media_type, c.versions)).collect();
        assert_eq!(cards.len(), 2);
        assert!(cards.contains(&(media_type::MOVIE, Some(2))));
        assert!(cards.contains(&(media_type::SERIE, Some(1))));
    }

    #[test]
    fn grouped_search_hidden_version_is_never_the_card() {
        let conn = grouping_db();
        // "Ted Lasso_fr" (id 1) is the lowest id of its group
        hide_channels_on(&conn, &[1]).unwrap();
        for sort in [sort_type::ALPHABETICAL_ASC, sort_type::PROVIDER] {
            let rows = search_on(&conn, Filters { sort, ..series_filters() }).unwrap();
            let ted = find(&rows, "Ted Lasso");
            assert_eq!((ted.id, ted.name.as_str(), ted.versions), (Some(2), "Ted Lasso-fr", Some(2)));
            assert_eq!(rows.iter().filter(|c| c.title.as_deref() == Some("Ted Lasso")).count(), 1);
        }
    }

    #[test]
    fn grouped_search_favorite_ignores_hidden_versions() {
        let conn = grouping_db();
        // Dune: its only favorite version is visible; Ted Lasso: favorite on a hidden version only
        conn.execute("UPDATE channels SET favorite = 1, hidden = 1 WHERE name = 'Ted Lasso_eng'", []).unwrap();
        let rows = search_on(&conn, series_filters()).unwrap();
        assert!(!find(&rows, "Ted Lasso").favorite);
        assert_eq!(find(&rows, "Ted Lasso").versions, Some(2));
        assert!(find(&rows, "Dune").favorite);
        // a visible favorite version that is not the card still marks the card
        conn.execute("UPDATE channels SET favorite = 1 WHERE name = 'Ted Lasso-fr'", []).unwrap();
        let rows = search_on(&conn, series_filters()).unwrap();
        assert!(find(&rows, "Ted Lasso").favorite);
    }

    /// Grouped page timings on the provider catalogue (scratch DB under /tmp, deleted after).
    /// OTV_VOD / OTV_SERIES point at the raw `get_vod_streams` / `get_series` JSON lists.
    #[test]
    #[ignore]
    fn grouped_search_real_size_benchmark() {
        let (Ok(vod), Ok(series)) = (std::env::var("OTV_VOD"), std::env::var("OTV_SERIES")) else {
            println!("OTV_VOD / OTV_SERIES not set, skipped");
            return;
        };
        let path = std::env::temp_dir().join(format!("otv-bench-{}.sqlite", std::process::id()));
        let _ = std::fs::remove_file(&path);
        struct Cleanup(std::path::PathBuf);
        impl Drop for Cleanup {
            fn drop(&mut self) {
                for ext in ["", "-wal", "-shm", "-journal"] {
                    let _ = std::fs::remove_file(format!("{}{ext}", self.0.display()));
                }
            }
        }
        let _cleanup = Cleanup(path.clone());
        let mut conn = Connection::open(&path).unwrap();
        create_structure_on(&conn).unwrap();
        migrations().to_latest(&mut conn).unwrap();
        conn.execute("INSERT INTO sources (id, name, source_type) VALUES (1, 's', 0)", []).unwrap();
        let tx = conn.transaction().unwrap();
        for (file, media, id_key) in [(&vod, media_type::MOVIE, "stream_id"), (&series, media_type::SERIE, "series_id")] {
            let list: Vec<serde_json::Value> =
                serde_json::from_str(&std::fs::read_to_string(file).unwrap()).unwrap();
            for entry in list {
                let text = |k: &str| {
                    entry[k].as_str().map(String::from).or_else(|| entry[k].as_i64().map(|v| v.to_string()))
                };
                let category = text("category_id").unwrap_or_default();
                let group = format!("Cat {category}");
                let group_id = get_or_insert_group(&tx, &group, &None, &1, media).unwrap();
                let id = text(id_key).unwrap_or_default();
                insert_channel(
                    &tx,
                    Channel {
                        name: text("name").unwrap_or_default(),
                        group: Some(group),
                        group_id: Some(group_id),
                        url: Some(match media {
                            media_type::MOVIE => format!("http://x/movie/{id}.mp4"),
                            _ => id.clone(),
                        }),
                        source_id: Some(1),
                        media_type: media,
                        stream_id: (media == media_type::MOVIE).then(|| id.parse().ok()).flatten(),
                        tmdb: text("tmdb").and_then(|t| t.trim().parse().ok()).filter(|t: &i64| *t > 0),
                        favorite: false,
                        ..Default::default()
                    },
                )
                .unwrap();
            }
        }
        analyze(&tx).unwrap();
        tx.commit().unwrap();
        // the grid order comes from the walk itself, never from a sort of every version
        for sort in [sort_type::PROVIDER, sort_type::ALPHABETICAL_ASC, sort_type::ALPHABETICAL_DESC] {
            let filters = Filters { media_types: Some(vec![media_type::MOVIE]), sort, ..series_filters() };
            let (conditions, params) = channel_conditions(&conn, &filters, &[media_type::MOVIE]).unwrap();
            let order = if sort == sort_type::ALPHABETICAL_DESC { "DESC" } else { "ASC" };
            let sql = format!("EXPLAIN QUERY PLAN {}", grouped_page_sql(&filters, &conditions, order));
            let all = params.iter().chain(params.iter()).map(|p| p.as_ref()).chain([&0 as &dyn rusqlite::ToSql, &36]);
            let plan: Vec<String> = conn
                .prepare(&sql)
                .unwrap()
                .query_map(params_from_iter(all), |r| r.get::<_, String>(3))
                .unwrap()
                .map(Result::unwrap)
                .collect();
            println!("plan sort {sort}: {plan:?}");
            assert!(plan.iter().all(|d| !d.contains("TEMP B-TREE")), "sort {sort}: {plan:?}");
        }
        for query in ["dune", "zzzz"] {
            let start = std::time::Instant::now();
            let filters = Filters {
                media_types: Some(vec![media_type::MOVIE]),
                query: Some(query.into()),
                ..series_filters()
            };
            let rows = search_on(&conn, filters).unwrap();
            println!("movies A-Z query {query:?}: {} rows, {} ms", rows.len(), start.elapsed().as_millis());
        }
        let mut slow = Vec::new();
        for (label, media) in [("movies", media_type::MOVIE), ("series", media_type::SERIE)] {
            for (sort_label, sort) in [
                ("provider", sort_type::PROVIDER),
                ("A-Z", sort_type::ALPHABETICAL_ASC),
                ("Z-A", sort_type::ALPHABETICAL_DESC),
            ] {
                for page in [1, 50] {
                    let filters = Filters {
                        source_ids: vec![1],
                        media_types: Some(vec![media]),
                        sort,
                        page,
                        preferred_version: Some("VO".into()),
                        ..series_filters()
                    };
                    let mut times: Vec<u128> = (0..3)
                        .map(|_| {
                            let start = std::time::Instant::now();
                            let rows = search_on(&conn, filters.clone()).unwrap();
                            assert_eq!(rows.len(), PAGE_SIZE as usize);
                            start.elapsed().as_millis()
                        })
                        .collect();
                    times.sort();
                    let median = times[1];
                    println!("{label:<6} {sort_label:<8} page {page:>2}: {median} ms");
                    if media == media_type::MOVIE && sort != sort_type::ALPHABETICAL_DESC && median > 150 {
                        slow.push(format!("{label} {sort_label} page {page}: {median} ms"));
                    }
                }
            }
        }
        assert!(slow.is_empty(), "over 150 ms: {slow:?}");
    }

    #[test]
    fn grouped_search_null_tmdb_never_merges() {
        let conn = mem_db();
        conn.execute("INSERT INTO sources (id, name, source_type) VALUES (1, 's', 1)", []).unwrap();
        for url in ["http://x/1", "http://x/2"] {
            conn.execute(
                "INSERT INTO channels (name, url, media_type, source_id, title, favorite)
                 VALUES ('Same', ?1, 1, 1, 'Same', 0)",
                [url],
            )
            .unwrap();
        }
        let rows = search_on(
            &conn,
            Filters { media_types: Some(vec![media_type::MOVIE]), ..series_filters() },
        )
        .unwrap();
        assert_eq!(rows.len(), 2);
        assert!(rows.iter().all(|c| c.versions == Some(1)));
    }
}
