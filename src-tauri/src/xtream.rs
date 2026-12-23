use crate::log;
use crate::logos::{LogoIndex, assign_logo};
use crate::media_type;
use crate::source_type;
use crate::sql;
use crate::sql::insert_season;
use crate::types::Channel;
use crate::types::ChannelPreserve;
use crate::types::EPG;
use crate::types::Season;
use crate::types::Source;
use crate::types::VersionInfo;
use crate::types::XtreamStatus;
use crate::utils::get_local_time;
use crate::utils::get_user_agent_from_source;
use crate::utils::http_client_builder;
use anyhow::anyhow;
use anyhow::{Context, Result};
use base64::Engine;
use base64::prelude::BASE64_STANDARD;
use chrono::DateTime;
use chrono::Local;
use chrono::NaiveDateTime;
use futures::future::join_all;
use rusqlite::Transaction;
use serde::Deserialize;
use serde::Serialize;
use std::collections::HashMap;
use std::str::FromStr;
use std::sync::{LazyLock, Mutex};
use std::time::Duration;
use tokio::join;
use url::Url;

const GET_LIVE_STREAMS: &str = "get_live_streams";
const GET_VODS: &str = "get_vod_streams";
const GET_SERIES: &str = "get_series";
const GET_VOD_INFO: &str = "get_vod_info";
const GET_SERIES_INFO: &str = "get_series_info";
const GET_SERIES_CATEGORIES: &str = "get_series_categories";
const GET_LIVE_STREAM_CATEGORIES: &str = "get_live_categories";
const GET_VOD_CATEGORIES: &str = "get_vod_categories";
const GET_EPG: &str = "get_simple_data_table";
const LIVE_STREAM_EXTENSION: &str = "ts";
const NO_SEASON_NUMBER: i64 = -9999;
const STATUS_TIMEOUT: Duration = Duration::from_secs(15);

#[derive(Serialize, Deserialize, Clone, Debug)]
struct XtreamStream {
    #[serde(default)]
    stream_id: serde_json::Value,
    name: Option<String>,
    #[serde(default)]
    category_id: serde_json::Value,
    stream_icon: Option<String>,
    #[serde(default)]
    series_id: serde_json::Value,
    cover: Option<String>,
    container_extension: Option<String>,
    #[serde(default)]
    tv_archive: serde_json::Value,
    #[serde(default)]
    tmdb: serde_json::Value,
}
#[derive(Serialize, Deserialize, Clone, Debug)]
struct XtreamSeries {
    seasons: Vec<XtreamSeason>,
    episodes: HashMap<String, Vec<XtreamEpisode>>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
struct XtreamSeason {
    #[serde(default)]
    season_number: serde_json::Value,
    #[serde(default)]
    overview: Option<String>,
    #[serde(default)]
    cover: Option<String>,
    #[serde(default)]
    cover_tmdb: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
struct XtreamEpisode {
    id: serde_json::Value,
    title: String,
    container_extension: String,
    #[serde(default)]
    episode_num: serde_json::Value,
    #[serde(default)]
    season: serde_json::Value,
    #[serde(default)]
    info: serde_json::Value,
}
#[derive(Serialize, Deserialize, Clone, Debug)]
struct XtreamEpisodeInfo {
    movie_image: Option<String>,
}
#[derive(Serialize, Deserialize, Clone, Debug)]
struct XtreamCategory {
    #[serde(default)]
    category_id: serde_json::Value,
    category_name: String,
}
#[derive(Serialize, Deserialize, Clone, Debug)]
struct XtreamEPG {
    epg_listings: Vec<XtreamEPGItem>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
struct XtreamEPGItem {
    id: serde_json::Value,
    #[serde(default)]
    title: Option<String>,
    #[serde(default)]
    description: Option<String>,
    start_timestamp: serde_json::Value,
    stop_timestamp: serde_json::Value,
    #[serde(default)]
    now_playing: serde_json::Value,
    #[serde(default)]
    has_archive: serde_json::Value,
    #[serde(default)]
    start: Option<String>,
    #[serde(default)]
    end: Option<String>,
}

fn build_xtream_url(source: &mut Source) -> Result<Url> {
    let mut url = Url::parse(&source.url.clone().context("Missing URL")?)?;
    source.url_origin = Some(
        Url::from_str(&source.url.clone().unwrap())?
            .origin()
            .ascii_serialization(),
    );
    url.query_pairs_mut()
        .append_pair(
            "username",
            &source.username.clone().context("Missing username")?,
        )
        .append_pair(
            "password",
            &source.password.clone().context("Missing password")?,
        );
    Ok(url)
}

pub async fn get_xtream(mut source: Source, wipe: bool) -> Result<()> {
    let url = build_xtream_url(&mut source)?;
    let user_agent = get_user_agent_from_source(&source)?;
    let (live, live_cats, vods, vods_cats, series, series_cats) = join!(
        get_xtream_http_data::<Vec<XtreamStream>>(url.clone(), GET_LIVE_STREAMS, &user_agent),
        get_xtream_http_data::<Vec<XtreamCategory>>(
            url.clone(),
            GET_LIVE_STREAM_CATEGORIES,
            &user_agent
        ),
        get_xtream_http_data::<Vec<XtreamStream>>(url.clone(), GET_VODS, &user_agent),
        get_xtream_http_data::<Vec<XtreamCategory>>(url.clone(), GET_VOD_CATEGORIES, &user_agent),
        get_xtream_http_data::<Vec<XtreamStream>>(url.clone(), GET_SERIES, &user_agent),
        get_xtream_http_data::<Vec<XtreamCategory>>(
            url.clone(),
            GET_SERIES_CATEGORIES,
            &user_agent
        ),
    );
    // All provider bodies are read by now; fetched before the import transaction so no write lock
    // is held during a network wait
    let index = crate::logo_catalog::get_index().await;
    let index = index.as_deref();
    let mut sql = sql::get_conn()?;
    let tx = sql.transaction()?;
    let mut channel_preserve: Vec<ChannelPreserve> = Vec::new();
    if wipe {
        channel_preserve =
            sql::get_preserve(&tx, source.id.context("no source id")?).unwrap_or_default();
        sql::wipe(&tx, source.id.context("Source should have id")?)?;
    } else {
        source.id = Some(sql::create_or_find_source_by_name(&tx, &source)?);
    }
    let mut fail_count = 0;
    live.and_then(|live| process_xtream(&tx, live, live_cats?, &source, media_type::LIVESTREAM, index))
        .unwrap_or_else(|e| {
            log::log(format!("{:?}", e.context("Failed to process live")));
            fail_count += 1;
        });
    vods.and_then(|vods: Vec<XtreamStream>| {
        process_xtream(&tx, vods, vods_cats?, &source, media_type::MOVIE, index)
    })
    .unwrap_or_else(|e| {
        log::log(format!("{:?}", e.context("Failed to process vods")));
        fail_count += 1;
    });
    series
        .and_then(|series: Vec<XtreamStream>| {
            process_xtream(&tx, series, series_cats?, &source, media_type::SERIE, index)
        })
        .unwrap_or_else(|e| {
            log::log(format!("{:?}", e.context("Failed to process series")));
            fail_count += 1;
        });
    // When refreshing, the source was wiped above: committing after a partial failure
    // would silently delete a whole category (and its favorites/history)
    if fail_count > 2 || (wipe && fail_count > 0) {
        match tx.rollback() {
            Ok(_) => {}
            Err(e) => log::log(format!("Failed to rollback tx: {:?}", e)),
        }
        return Err(anyhow::anyhow!(
            "{fail_count} Xtream request(s) failed, see logs for details"
        ));
    }
    if wipe {
        sql::restore_preserve(&tx, source.id.context("no source id")?, channel_preserve)?;
    }
    sql::analyze(&tx)?;
    tx.commit()?;
    Ok(())
}

async fn get_xtream_http_data<T>(mut url: Url, action: &str, user_agent: &String) -> Result<T>
where
    T: serde::de::DeserializeOwned,
{
    const ATTEMPTS: u32 = 3;
    let client = http_client_builder().user_agent(user_agent).build()?;
    url.query_pairs_mut().append_pair("action", action);
    let mut attempt = 1;
    loop {
        // Providers often cut huge lists (VOD) mid-transfer: retry those, but not
        // unreachable hosts or non-JSON answers, which would fail the same way again
        let body = match client.get(url.clone()).send().await {
            Ok(res) => res.bytes().await,
            Err(e) => Err(e),
        };
        match body {
            Ok(bytes) => return Ok(serde_json::from_slice::<T>(&bytes)?),
            Err(e) if attempt < ATTEMPTS && (e.is_body() || e.is_decode() || e.is_timeout()) => {
                log::log(format!("Retrying {action} after: {:?}", e));
                tokio::time::sleep(Duration::from_millis(500 * attempt as u64)).await;
                attempt += 1;
            }
            Err(e) => return Err(e.into()),
        }
    }
}

fn process_xtream(
    tx: &Transaction,
    streams: Vec<XtreamStream>,
    cats: Vec<XtreamCategory>,
    source: &Source,
    stream_type: u8,
    index: Option<&LogoIndex>,
) -> Result<()> {
    let cats: HashMap<String, String> = cats
        .into_iter()
        .filter_map(|f| {
            let category_id = get_serde_json_string(&f.category_id);
            category_id.map(|cid| (cid, f.category_name))
        })
        .collect();
    let mut groups: HashMap<String, i64> = HashMap::new();
    for live in streams {
        let category_name = get_cat_name(&cats, get_serde_json_string(&live.category_id));
        convert_xtream_live_to_channel(live, &source, stream_type.clone(), category_name)
            .and_then(|mut channel| {
                assign_logo(&mut channel, index);
                sql::set_channel_group_id(
                    &mut groups,
                    &mut channel,
                    &tx,
                    source.id.as_ref().unwrap(),
                )
                .unwrap_or_else(|e| log::log(format!("{:?}", e)));
                sql::insert_channel(&tx, channel)?;
                Ok(())
            })
            .unwrap_or_else(|e| log::log(format!("{:?}", e)));
    }
    Ok(())
}

fn get_cat_name(cats: &HashMap<String, String>, category_id: Option<String>) -> Option<String> {
    if category_id.is_none() {
        return None;
    }
    return cats.get(&category_id.unwrap()).map(|t| t.to_string());
}

fn convert_xtream_live_to_channel(
    stream: XtreamStream,
    source: &Source,
    stream_type: u8,
    category_name: Option<String>,
) -> Result<Channel> {
    let stream_id = get_serde_json_u64(&stream.stream_id);
    Ok(Channel {
        id: None,
        group: category_name.map(|x| x.trim().to_string()),
        image: stream
            .stream_icon
            .or(stream.cover)
            .map(|x| x.trim().to_string()),
        media_type: stream_type.clone(),
        name: stream.name.context("No name")?.trim().to_string(),
        source_id: source.id,
        url: if stream_type == media_type::SERIE {
            get_serde_json_string(&stream.series_id)
        } else {
            Some(get_url(
                stream_id.context("missing stream id")?.to_string(),
                source,
                stream_type,
                stream.container_extension,
            )?)
        },
        stream_id,
        favorite: false,
        group_id: None,
        series_id: None,
        tv_archive: get_serde_json_u64(&stream.tv_archive).map(|x| x == 1),
        season_id: None,
        episode_num: None,
        hidden: Some(false),
        logo: None,
        tmdb: parse_tmdb(&stream.tmdb),
        ..Default::default()
    })
}

fn get_url(
    stream_id: String,
    source: &Source,
    stream_type: u8,
    extension: Option<String>,
) -> Result<String> {
    Ok(format!(
        "{}/{}/{}/{}/{}.{}",
        source.url_origin.clone().unwrap(),
        get_media_type_string(stream_type)?,
        source.username.clone().unwrap(),
        source.password.clone().unwrap(),
        stream_id,
        extension.unwrap_or(LIVE_STREAM_EXTENSION.to_string())
    ))
}

fn get_media_type_string(stream_type: u8) -> Result<String> {
    match stream_type {
        media_type::LIVESTREAM => Ok("live".to_string()),
        media_type::MOVIE => Ok("movie".to_string()),
        media_type::SERIE => Ok("series".to_string()),
        _ => Err(anyhow!("Invalid stream_type")),
    }
}

pub async fn get_episodes(channel: Channel) -> Result<()> {
    let series_id = channel.url.context("no url")?.parse()?;
    if sql::series_has_episodes(series_id, channel.source_id.context("no source id")?)
        .unwrap_or_else(|e| {
            log::log(format!("{:?}", e));
            return false;
        })
    {
        return Ok(());
    }
    let mut source = sql::get_source_from_id(channel.source_id.context("no source id")?)?;
    let mut url = build_xtream_url(&mut source)?;
    let user_agent = get_user_agent_from_source(&source)?;
    url.query_pairs_mut()
        .append_pair("series_id", &series_id.to_string());
    let mut series =
        get_xtream_http_data::<XtreamSeries>(url, GET_SERIES_INFO, &user_agent).await?;
    let mut episodes: Vec<XtreamEpisode> = series
        .episodes
        .into_values()
        .flat_map(|episode| episode)
        .collect();
    series
        .seasons
        .sort_by_key(|f| get_serde_json_i64(&f.season_number));
    let seasons: HashMap<i64, XtreamSeason> = series
        .seasons
        .iter()
        .filter_map(|x| get_serde_json_i64(&x.season_number).map(|y| (y, x.clone())))
        .collect();
    episodes.sort_by(|a, b| {
        get_serde_json_u64(&a.season)
            .cmp(&get_serde_json_u64(&b.season))
            .then_with(|| {
                get_serde_json_u64(&a.episode_num).cmp(&get_serde_json_u64(&b.episode_num))
            })
    });
    insert_episodes(&source, seasons, episodes, series_id, channel.image)?;
    Ok(())
}

fn insert_episodes(
    source: &Source,
    seasons: HashMap<i64, XtreamSeason>,
    episodes: Vec<XtreamEpisode>,
    series_id: u64,
    default_season_image: Option<String>,
) -> Result<()> {
    let mut seasons_db: HashMap<i64, i64> = HashMap::new();
    sql::do_tx(|tx| {
        for episode in episodes {
            match insert_episode(
                episode.clone(),
                source,
                tx,
                &mut seasons_db,
                &seasons,
                series_id,
                default_season_image.clone(),
            )
            .with_context(|| format!("Failed to insert episode {:?}", episode))
            {
                Ok(_) => (),
                Err(e) => {
                    log::log(format!("{:?}", e));
                    continue;
                }
            }
        }
        Ok(())
    })
}

fn insert_episode(
    episode: XtreamEpisode,
    source: &Source,
    tx: &Transaction,
    seasons_db: &mut HashMap<i64, i64>,
    seasons: &HashMap<i64, XtreamSeason>,
    series_id: u64,
    default_season_image: Option<String>,
) -> Result<()> {
    let season_number = get_serde_json_i64(&episode.season).unwrap_or(NO_SEASON_NUMBER);
    let season_id = seasons_db.get(&season_number);
    let season_id: i64 = match season_id {
        Some(s) => s.clone(),
        None => {
            let season = seasons
                .get(&season_number)
                .and_then(|f| {
                    xtream_season_to_season(f.clone(), source.id.unwrap(), series_id)
                        .with_context(|| "Failed to convert XtreamSeason to Season")
                        .inspect_err(|e| log::log(format!("{}", e)))
                        .ok()
                })
                .unwrap_or_else(|| {
                    create_makeshift_season(
                        season_number,
                        series_id,
                        source.id.unwrap(),
                        default_season_image,
                    )
                });
            let id = insert_season(tx, season)?;
            seasons_db.insert(season_number, id);
            id
        }
    };
    let episode = episode_to_channel(episode, &source, series_id, season_id)?;
    sql::insert_channel(&tx, episode)?;
    Ok(())
}

fn create_makeshift_season(
    number: i64,
    series_id: u64,
    source_id: i64,
    image: Option<String>,
) -> Season {
    Season {
        name: match number == NO_SEASON_NUMBER {
            true => "Uncategorized".to_string(),
            false => format!("Season {number}"),
        },
        series_id,
        season_number: number,
        source_id,
        image,
        ..Default::default()
    }
}

fn get_serde_json_string(value: &serde_json::Value) -> Option<String> {
    value
        .as_str()
        .map(|cid| cid.to_string())
        .or_else(|| value.as_u64().map(|cid| cid.to_string()))
        .map(|cid| cid.trim().to_string())
}

fn get_serde_json_u64(value: &serde_json::Value) -> Option<u64> {
    value
        .as_str()
        .and_then(|val| val.trim().parse::<u64>().ok())
        .or_else(|| value.as_u64())
}

fn get_serde_json_i64(value: &serde_json::Value) -> Option<i64> {
    value
        .as_str()
        .and_then(|val| val.trim().parse::<i64>().ok())
        .or_else(|| value.as_i64())
}

/// Version info cache key: what the provider is asked about (source, type, and the movie's
/// stream id or the series id). Not the channel id: a refresh reinserts the channels and
/// rowids get reused by other titles.
type VersionInfoKey = (i64, u8, String);

static VERSION_INFO_CACHE: LazyLock<Mutex<HashMap<VersionInfoKey, VersionInfo>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

/// Provider request for a version's details: (action, parameter, value)
fn version_info_request(channel: &Channel) -> Result<(&'static str, &'static str, String)> {
    match channel.media_type {
        media_type::MOVIE => Ok((
            GET_VOD_INFO,
            "vod_id",
            channel.stream_id.context("no stream id")?.to_string(),
        )),
        media_type::SERIE => Ok((GET_SERIES_INFO, "series_id", channel.url.clone().context("no url")?)),
        _ => Err(anyhow!("no version info for this media type")),
    }
}

fn version_info_key(channel: &Channel) -> Result<VersionInfoKey> {
    let (_, _, value) = version_info_request(channel)?;
    Ok((channel.source_id.context("no source id")?, channel.media_type, value))
}

/// Technical details of one version (resolution, codecs, year...) from the provider,
/// cached for the session per provider item; failures are not cached
pub async fn get_version_info(channel: Channel) -> Result<VersionInfo> {
    let key = version_info_key(&channel)?;
    if let Some(cached) = VERSION_INFO_CACHE.lock().ok().and_then(|c| c.get(&key).cloned()) {
        return Ok(cached);
    }
    let (action, param, value) = version_info_request(&channel)?;
    let mut source = sql::get_source_from_id(key.0)?;
    let mut url = build_xtream_url(&mut source)?;
    let user_agent = get_user_agent_from_source(&source)?;
    url.query_pairs_mut().append_pair(param, &value);
    let body = get_xtream_http_data::<serde_json::Value>(url, action, &user_agent).await?;
    let info = parse_version_info(&body, channel.media_type);
    if let Ok(mut cache) = VERSION_INFO_CACHE.lock() {
        cache.insert(key, info.clone());
    }
    Ok(info)
}

fn get_serde_json_f32(value: &serde_json::Value) -> Option<f32> {
    value
        .as_str()
        .and_then(|val| val.trim().parse::<f32>().ok())
        .or_else(|| value.as_f64().map(|v| v as f32))
}

fn get_serde_json_u32(value: &serde_json::Value) -> Option<u32> {
    get_serde_json_u64(value).and_then(|v| u32::try_from(v).ok())
}

fn non_empty(value: Option<String>) -> Option<String> {
    value.filter(|v| !v.is_empty())
}

/// Reads what the provider says about a movie (`info`) or a series (`info` header plus the
/// technical stream of the first episode of the lowest season). Every field is optional.
pub fn parse_version_info(body: &serde_json::Value, media_type: u8) -> VersionInfo {
    let info = &body["info"];
    let date_key = if media_type == media_type::SERIE { "releaseDate" } else { "releasedate" };
    let tech = if media_type == media_type::SERIE {
        body["episodes"]
            .as_object()
            .and_then(|seasons| {
                seasons
                    .iter()
                    .filter_map(|(k, v)| Some((k.trim().parse::<i64>().ok()?, v)))
                    .min_by_key(|(k, _)| *k)
            })
            .map(|(_, episodes)| &episodes[0]["info"])
            .unwrap_or(&serde_json::Value::Null)
    } else {
        info
    };
    let (video, audio) = (&tech["video"], &tech["audio"]);
    VersionInfo {
        width: get_serde_json_u32(&video["width"]),
        height: get_serde_json_u32(&video["height"]),
        video_codec: non_empty(get_serde_json_string(&video["codec_name"])),
        audio_codec: non_empty(get_serde_json_string(&audio["codec_name"])),
        audio_channels: get_serde_json_u32(&audio["channels"]),
        year: get_serde_json_string(&info[date_key])
            .map(|d| d.chars().take(4).collect::<String>())
            .filter(|y| !y.is_empty()),
        genre: non_empty(get_serde_json_string(&info["genre"])),
        rating: get_serde_json_f32(&info["rating"]),
    }
}

fn parse_tmdb(v: &serde_json::Value) -> Option<i64> {
    get_serde_json_i64(v).filter(|id| *id > 0)
}

fn xtream_season_to_season(season: XtreamSeason, source_id: i64, series_id: u64) -> Result<Season> {
    let season_number = get_serde_json_i64(&season.season_number).context("no season number")?;
    Ok(Season {
        season_number,
        series_id,
        source_id,
        image: season.cover_tmdb.or(season.cover).or(season.overview),
        name: format!("Season {season_number}"),
        ..Default::default()
    })
}

fn episode_to_channel(
    episode: XtreamEpisode,
    source: &Source,
    series_id: u64,
    season_id: i64,
) -> Result<Channel> {
    Ok(Channel {
        id: None,
        group: None,
        image: serde_json::from_value::<XtreamEpisodeInfo>(episode.info)
            .map(|e| e.movie_image)
            .unwrap_or_default(),
        media_type: media_type::MOVIE,
        name: episode.title.trim().to_string(),
        source_id: source.id,
        url: Some(get_url(
            get_serde_json_string(&episode.id).context("no id")?,
            &source,
            media_type::SERIE,
            Some(episode.container_extension),
        )?),
        series_id: Some(series_id),
        episode_num: get_serde_json_i64(&episode.episode_num),
        season_id: Some(season_id),
        stream_id: None,
        group_id: None,
        favorite: false,
        tv_archive: None,
        hidden: Some(false),
        logo: None,
        ..Default::default()
    })
}

pub async fn get_epg(channel: Channel) -> Result<Vec<EPG>> {
    let mut source = sql::get_source_from_id(channel.source_id.context("no source id")?)?;
    let mut url = build_xtream_url(&mut source)?;
    let user_agent = get_user_agent_from_source(&source)?;
    let stream_id = channel.stream_id.context("No stream id")?.to_string();
    url.query_pairs_mut().append_pair("stream_id", &stream_id);
    let epg: XtreamEPG = get_xtream_http_data(url, GET_EPG, &user_agent).await?;
    let url = get_timeshift_url_base(&source)?;
    let current_time = Local::now();
    let mut otv_epgs = Vec::new();
    for item in epg.epg_listings {
        // One malformed listing must not hide the whole EPG
        let item = match xtream_epg_to_epg(item, &url, &stream_id) {
            Ok(item) => item,
            Err(e) => {
                log::log(format!("{:?}", e.context("Skipping invalid EPG listing")));
                continue;
            }
        };
        if is_valid_epg(&item, &current_time)? {
            otv_epgs.push(item);
        }
    }
    Ok(otv_epgs)
}

/// One programme of a channel's guide, as the provider lists it
#[derive(Clone, Debug, PartialEq)]
pub struct Listing {
    pub start: i64,
    pub stop: i64,
    pub title: String,
    pub description: String,
}

/// The whole guide the provider holds for a stream (past programmes included)
pub async fn get_listings(mut source: Source, stream_id: u64) -> Result<Vec<Listing>> {
    let mut url = build_xtream_url(&mut source)?;
    let user_agent = get_user_agent_from_source(&source)?;
    url.query_pairs_mut()
        .append_pair("stream_id", &stream_id.to_string());
    let epg: XtreamEPG = get_xtream_http_data(url, GET_EPG, &user_agent).await?;
    Ok(epg
        .epg_listings
        .into_iter()
        .filter_map(|item| {
            Some(Listing {
                start: get_serde_json_i64(&item.start_timestamp)?,
                stop: get_serde_json_i64(&item.stop_timestamp)?,
                title: decode_base64(item.title),
                description: decode_base64(item.description),
            })
        })
        .collect())
}

fn is_valid_epg(epg: &EPG, now: &DateTime<Local>) -> Result<bool> {
    let epg_start_local = crate::utils::get_local_time(epg.start_timestamp)?;
    if epg_start_local < *now && !epg.has_archive && !epg.now_playing {
        return Ok(false);
    }
    Ok(true)
}

fn decode_base64(value: Option<String>) -> String {
    value
        .and_then(|v| BASE64_STANDARD.decode(v.trim()).ok())
        .map(|bytes| String::from_utf8_lossy(&bytes).to_string())
        .unwrap_or_default()
}

fn xtream_epg_to_epg(epg: XtreamEPGItem, url: &Url, stream_id: &str) -> Result<EPG> {
    let start_timestamp =
        get_serde_json_i64(&epg.start_timestamp).context("no valid start timestamp")?;
    let timeshift_url = match (get_serde_json_u64(&epg.has_archive), epg.start, epg.end) {
        (Some(1), Some(start), Some(end)) => {
            Some(get_timeshift_url(url.clone(), start, end, stream_id)?)
        }
        _ => None,
    };
    Ok(EPG {
        epg_id: get_serde_json_string(&epg.id).context("no epg id")?,
        title: decode_base64(epg.title),
        description: decode_base64(epg.description),
        start_time: get_local_time(start_timestamp)?
            .format("%B %d, %H:%M")
            .to_string(),
        end_time: get_local_time(
            get_serde_json_i64(&epg.stop_timestamp).context("no valid end timestamp")?,
        )?
        .format("%B %d, %H:%M")
        .to_string(),
        start_timestamp,
        has_archive: timeshift_url.is_some(),
        timeshift_url,
        now_playing: get_serde_json_u64(&epg.now_playing) == Some(1),
    })
}

fn get_timeshift_url_base(source: &Source) -> Result<Url> {
    let mut url = Url::parse(source.url_origin.as_ref().context("no origin")?)?;
    url.path_segments_mut()
        .map_err(|_| anyhow::anyhow!("Can't mutate url"))?
        .extend(&["streaming", "timeshift.php"]);
    url.query_pairs_mut()
        .append_pair("username", source.username.as_ref().context("no username")?)
        .append_pair("password", source.password.as_ref().context("no password")?);
    Ok(url)
}

fn get_timeshift_url(mut url: Url, start: String, end: String, stream_id: &str) -> Result<String> {
    let start = NaiveDateTime::parse_from_str(&start, "%Y-%m-%d %H:%M:%S")?;
    let duration = NaiveDateTime::parse_from_str(&end, "%Y-%m-%d %H:%M:%S")?
        .signed_duration_since(start)
        .num_minutes()
        .to_string();
    let start = start.format("%Y-%m-%d:%H-%M").to_string();
    url.query_pairs_mut()
        .append_pair("stream", stream_id)
        .append_pair("start", &start)
        .append_pair("duration", &duration);
    Ok(url.to_string())
}

async fn get_status(source: &mut Source) -> Result<(i64, XtreamStatus)> {
    let url = build_xtream_url(source)?;
    let user_agent = get_user_agent_from_source(&source)?;
    let client = http_client_builder()
        .user_agent(user_agent)
        .timeout(STATUS_TIMEOUT)
        .build()?;
    let data = client.get(url).send().await?.json::<XtreamStatus>().await?;
    Ok((source.id.context("no id")?, data))
}

pub async fn get_all_expiries() -> Result<HashMap<i64, i64>> {
    let mut sources = sql::get_sources_by_type(source_type::XTREAM)?;
    let to_await = sources.iter_mut().map(|source| get_status(source));
    let results: Vec<std::result::Result<(i64, XtreamStatus), anyhow::Error>> =
        join_all(to_await).await;
    let statuses: HashMap<i64, i64> = results
        .into_iter()
        .flatten()
        .filter_map(|(id, status)| {
            let exp_date = get_serde_json_i64(&status.user_info.exp_date)?;
            Some((id, exp_date))
        })
        .collect();
    Ok(statuses)
}

#[cfg(test)]
mod test_xtream {
    use super::*;

    #[test]
    fn parse_tmdb_forms() {
        use serde_json::json;
        assert_eq!(parse_tmdb(&json!("97546")), Some(97546));
        assert_eq!(parse_tmdb(&json!(97546)), Some(97546));
        for v in [json!(""), json!("0"), json!(0), json!(null), json!("abc")] {
            assert_eq!(parse_tmdb(&v), None);
        }
    }

    fn base_url() -> Url {
        Url::parse("http://provider.local/streaming/timeshift.php").unwrap()
    }

    #[test]
    fn test_epg_with_missing_and_invalid_fields() {
        let item: XtreamEPGItem = serde_json::from_value(serde_json::json!({
            "id": "42",
            "title": "not base64 !!",
            "description": null,
            "start_timestamp": "1700000000",
            "stop_timestamp": 1700003600,
            "now_playing": "1",
            "has_archive": 1
        }))
        .unwrap();
        let epg = xtream_epg_to_epg(item, &base_url(), "7").unwrap();
        assert_eq!(epg.epg_id, "42");
        assert_eq!(epg.title, "");
        assert_eq!(epg.description, "");
        assert!(epg.now_playing);
        // has_archive without start/end can't produce a timeshift url
        assert!(!epg.has_archive);
        assert!(epg.timeshift_url.is_none());
    }

    #[test]
    fn test_epg_with_archive() {
        let item: XtreamEPGItem = serde_json::from_value(serde_json::json!({
            "id": 1,
            "title": BASE64_STANDARD.encode("News"),
            "description": BASE64_STANDARD.encode("Daily news"),
            "start_timestamp": 1700000000,
            "stop_timestamp": 1700003600,
            "now_playing": 0,
            "has_archive": "1",
            "start": "2023-11-14 22:13:20",
            "end": "2023-11-14 23:13:20"
        }))
        .unwrap();
        let epg = xtream_epg_to_epg(item, &base_url(), "7").unwrap();
        assert_eq!(epg.title, "News");
        assert_eq!(epg.description, "Daily news");
        assert!(epg.has_archive);
        let url = epg.timeshift_url.unwrap();
        assert!(url.contains("duration=60"));
        assert!(url.contains("stream=7"));
    }
}

#[cfg(test)]
mod http_retry_tests {
    use super::*;
    use std::sync::Arc;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    /// Serves `truncated` broken chunked responses (connection closed mid-body), then a valid one
    async fn flaky_server(truncated: usize) -> (Url, Arc<AtomicUsize>) {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = Url::parse(&format!("http://{}/player_api.php", listener.local_addr().unwrap())).unwrap();
        let hits = Arc::new(AtomicUsize::new(0));
        let counter = hits.clone();
        tokio::spawn(async move {
            loop {
                let (mut sock, _) = listener.accept().await.unwrap();
                let n = counter.fetch_add(1, Ordering::SeqCst);
                let mut buf = [0u8; 4096];
                let _ = sock.read(&mut buf).await;
                let head = "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n";
                let body = if n < truncated { "5\r\n[1,2," } else { "5\r\n[1,2]\r\n0\r\n\r\n" };
                let _ = sock.write_all(format!("{head}{body}").as_bytes()).await;
                let _ = sock.shutdown().await;
            }
        });
        (url, hits)
    }

    #[tokio::test]
    async fn retries_a_body_cut_mid_transfer() {
        let (url, hits) = flaky_server(1).await;
        let data: Vec<u32> = get_xtream_http_data(url, GET_VODS, &"ua".to_string()).await.unwrap();
        assert_eq!(data, vec![1, 2]);
        assert_eq!(hits.load(Ordering::SeqCst), 2);
    }

    #[tokio::test]
    async fn gives_up_after_three_attempts() {
        let (url, hits) = flaky_server(usize::MAX).await;
        let res: Result<Vec<u32>> = get_xtream_http_data(url, GET_VODS, &"ua".to_string()).await;
        assert!(res.is_err());
        assert_eq!(hits.load(Ordering::SeqCst), 3);
    }

    use serde_json::json;

    #[test]
    fn version_info_cache_follows_the_provider_item() {
        let movie = |id: i64, stream_id: u64| Channel {
            id: Some(id),
            media_type: media_type::MOVIE,
            source_id: Some(1),
            stream_id: Some(stream_id),
            ..Default::default()
        };
        // a refresh reuses rowid 7 for another film: it must not get the old film's info
        assert_ne!(version_info_key(&movie(7, 438631)).unwrap(), version_info_key(&movie(7, 1901373)).unwrap());
        // the same film under a new rowid keeps its entry
        assert_eq!(version_info_key(&movie(7, 438631)).unwrap(), version_info_key(&movie(9, 438631)).unwrap());
        let serie = |id: i64, source_id: i64| Channel {
            id: Some(id),
            media_type: media_type::SERIE,
            source_id: Some(source_id),
            url: Some("97546".into()),
            ..Default::default()
        };
        assert_eq!(version_info_key(&serie(7, 1)).unwrap(), (1, media_type::SERIE, "97546".to_string()));
        assert_ne!(version_info_key(&serie(7, 1)).unwrap(), version_info_key(&serie(7, 2)).unwrap());
        assert!(version_info_key(&Channel { media_type: media_type::LIVESTREAM, source_id: Some(1), ..Default::default() }).is_err());
    }

    #[test]
    fn parse_version_info_movie() {
        let body = json!({"info": {"releasedate": "2024-02-27", "genre": "Science-Fiction, Aventure", "rating": "8.301", "video": {"codec_name": "hevc", "width": 3840, "height": 1600}, "audio": {"codec_name": "eac3", "channels": 6}}});
        let v = parse_version_info(&body, media_type::MOVIE);
        assert_eq!(v.height, Some(1600));
        assert_eq!(v.width, Some(3840));
        assert_eq!(v.video_codec.as_deref(), Some("hevc"));
        assert_eq!(v.audio_channels, Some(6));
        assert_eq!(v.year.as_deref(), Some("2024"));
        assert_eq!(v.rating, Some(8.301));
    }

    #[test]
    fn parse_version_info_movie_without_tech() {
        let body = json!({"info": {"releasedate": "2021-09-15", "genre": "SF"}});
        let v = parse_version_info(&body, media_type::MOVIE);
        assert_eq!((v.width, v.height, v.video_codec, v.audio_codec, v.audio_channels), (None, None, None, None, None));
        assert_eq!(v.year.as_deref(), Some("2021"));
        assert_eq!(v.genre.as_deref(), Some("SF"));
    }

    #[test]
    fn parse_version_info_series() {
        let body = json!({
            "info": {"releaseDate": "2020-08-14", "genre": "Comédie / Drame", "rating": "9"},
            "episodes": {
                "2": [{"info": {"video": {"height": 1080}}}],
                "1": [{"info": {"video": {"codec_name": "h264", "width": 720, "height": 404}, "audio": {"codec_name": "aac", "channels": 2}}}]
            }
        });
        let v = parse_version_info(&body, media_type::SERIE);
        assert_eq!(v.height, Some(404));
        assert_eq!(v.year.as_deref(), Some("2020"));
        assert_eq!(v.audio_channels, Some(2));
        assert_eq!(v.rating, Some(9.0));
    }

    #[test]
    fn parse_version_info_garbage() {
        for mt in [media_type::MOVIE, media_type::SERIE] {
            assert_eq!(parse_version_info(&json!([]), mt), VersionInfo::default());
            assert_eq!(parse_version_info(&json!({"info": []}), mt), VersionInfo::default());
        }
    }
}
