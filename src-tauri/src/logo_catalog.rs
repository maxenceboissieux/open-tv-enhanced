//! On-disk + in-memory cache of the iptv-org channels/logos catalogue.

use crate::logos::{IptvChannel, IptvLogo, LogoIndex};
use anyhow::{Context, Result, bail};
use serde::de::{DeserializeOwned, IgnoredAny};
use serde::{Deserialize, Serialize};
use std::future::Future;
use std::path::{Path, PathBuf};
use std::sync::{Arc, LazyLock};
use std::time::Duration;
use tokio::sync::Mutex;

const CHANNELS_URL: &str = "https://iptv-org.github.io/api/channels.json";
const LOGOS_URL: &str = "https://iptv-org.github.io/api/logos.json";
const MAX_AGE_SECS: i64 = 7 * 86400;
const FETCH_TIMEOUT: Duration = Duration::from_secs(30);
const FAILURE_BACKOFF_SECS: i64 = 600;
const MAX_DOWNLOAD_BYTES: usize = 64 * 1024 * 1024;

const CHANNELS_FILE: &str = "channels.json";
const LOGOS_FILE: &str = "logos.json";
const META_FILE: &str = "meta.json";

#[derive(Serialize, Deserialize)]
struct Meta {
    fetched_at: i64,
}

#[derive(Default)]
struct State {
    /// In-memory index with the `fetched_at` it was built from.
    index: Option<(Arc<LogoIndex>, i64)>,
    /// Time of the last failed fetch, to avoid hammering an unreachable host.
    last_failure: Option<i64>,
    /// A background refresh of a stale cache is running.
    refreshing: bool,
}

static STATE: LazyLock<Arc<Mutex<State>>> = LazyLock::new(|| Arc::new(Mutex::new(State::default())));

pub fn cache_dir() -> Result<PathBuf> {
    let dir = directories::ProjectDirs::from("dev", "fredol", "open-tv")
        .context("no project dirs")?
        .cache_dir()
        .join("iptv-org");
    std::fs::create_dir_all(&dir)?;
    Ok(dir)
}

/// A `fetched_at` in the future (clock skew) is treated as stale.
pub fn is_fresh(fetched_at: i64, now: i64) -> bool {
    fetched_at <= now && now - fetched_at < MAX_AGE_SECS
}

fn read_meta(dir: &Path) -> Option<i64> {
    let bytes = std::fs::read(dir.join(META_FILE)).ok()?;
    serde_json::from_slice::<Meta>(&bytes)
        .ok()
        .map(|m| m.fetched_at)
}

fn read_json<T: DeserializeOwned>(path: &Path) -> Option<T> {
    let bytes = std::fs::read(path).ok()?;
    match serde_json::from_slice(&bytes) {
        Ok(v) => Some(v),
        Err(e) => {
            crate::log::log(format!("logo catalogue: bad {}: {e}", path.display()));
            None
        }
    }
}

pub fn load_cached(dir: &Path) -> Option<(LogoIndex, i64)> {
    let fetched_at = read_meta(dir)?;
    let channels: Vec<IptvChannel> = read_json(&dir.join(CHANNELS_FILE))?;
    let logos: Vec<IptvLogo> = read_json(&dir.join(LOGOS_FILE))?;
    Some((LogoIndex::build(channels, logos), fetched_at))
}

async fn download(client: &reqwest::Client, url: &str) -> Result<Vec<u8>> {
    let mut resp = client.get(url).send().await?.error_for_status()?;
    if resp
        .content_length()
        .is_some_and(|l| l > MAX_DOWNLOAD_BYTES as u64)
    {
        bail!("{url}: response too large");
    }
    let mut buf = Vec::new();
    while let Some(chunk) = resp.chunk().await? {
        if buf.len() + chunk.len() > MAX_DOWNLOAD_BYTES {
            bail!("{url}: response too large");
        }
        buf.extend_from_slice(&chunk);
    }
    Ok(buf)
}

fn ensure_json_array(bytes: &[u8], what: &str) -> Result<()> {
    serde_json::from_slice::<Vec<IgnoredAny>>(bytes)
        .map(|_| ())
        .with_context(|| format!("{what}: not a JSON array"))
}

fn write_tmp(dir: &Path, name: &str, bytes: &[u8]) -> Result<PathBuf> {
    let tmp = dir.join(format!("{name}.tmp"));
    std::fs::write(&tmp, bytes)?;
    Ok(tmp)
}

/// Validates both payloads, stages them as .tmp, renames both, then writes
/// meta.json last so a partially written cache is never considered valid.
fn commit(dir: &Path, channels: &[u8], logos: &[u8], now: i64) -> Result<()> {
    ensure_json_array(channels, CHANNELS_FILE)?;
    ensure_json_array(logos, LOGOS_FILE)?;
    let c_tmp = write_tmp(dir, CHANNELS_FILE, channels)?;
    let l_tmp = write_tmp(dir, LOGOS_FILE, logos)?;
    let m_tmp = write_tmp(
        dir,
        META_FILE,
        &serde_json::to_vec(&Meta { fetched_at: now })?,
    )?;
    std::fs::rename(c_tmp, dir.join(CHANNELS_FILE))?;
    std::fs::rename(l_tmp, dir.join(LOGOS_FILE))?;
    std::fs::rename(m_tmp, dir.join(META_FILE))?;
    Ok(())
}

pub async fn fetch_into(dir: &Path) -> Result<()> {
    let client = crate::utils::http_client_builder().build()?;
    let channels = download(&client, CHANNELS_URL).await?;
    let logos = download(&client, LOGOS_URL).await?;
    let dir = dir.to_owned();
    let now = chrono::Utc::now().timestamp();
    tokio::task::spawn_blocking(move || commit(&dir, &channels, &logos, now)).await?
}

async fn load_cached_blocking(dir: &Path) -> Option<(LogoIndex, i64)> {
    let dir = dir.to_owned();
    match tokio::task::spawn_blocking(move || load_cached(&dir)).await {
        Ok(r) => r,
        Err(e) => {
            crate::log::log(format!("logo catalogue load task failed: {e}"));
            None
        }
    }
}

/// Runs `fetch` (bounded by `timeout`) and loads the new cache. None on any failure.
async fn download_and_load(
    dir: &Path,
    fetch: impl Future<Output = Result<()>>,
    timeout: Duration,
) -> Option<(Arc<LogoIndex>, i64)> {
    match tokio::time::timeout(timeout, fetch).await {
        Ok(Ok(())) => {
            if let Some((i, at)) = load_cached_blocking(dir).await {
                return Some((Arc::new(i), at));
            }
            crate::log::log("logo catalogue: fetched cache unreadable".to_string());
        }
        Ok(Err(e)) => crate::log::log(format!("logo catalogue fetch failed: {e:?}")),
        Err(_) => crate::log::log("logo catalogue fetch timed out".to_string()),
    }
    None
}

/// Fresh cache: returned. Missing cache: blocks on the download (bounded by `timeout`).
/// Stale cache: returned immediately while a single background task refreshes it.
async fn get_index_in<F>(
    state: &Arc<Mutex<State>>,
    dir: &Path,
    now: i64,
    fetch: F,
    timeout: Duration,
    backoff: i64,
) -> Option<Arc<LogoIndex>>
where
    F: Future<Output = Result<()>> + Send + 'static,
{
    let mut st = state.lock().await;
    let mut best = st.index.clone();
    // reload from disk only when it is newer than what we hold
    let disk_newer = read_meta(dir).is_some_and(|d| best.as_ref().is_none_or(|(_, m)| d > *m));
    if disk_newer {
        if let Some((i, at)) = load_cached_blocking(dir).await {
            best = Some((Arc::new(i), at));
            st.index = best.clone();
        }
    }
    if let Some((i, at)) = &best {
        if is_fresh(*at, now) {
            return Some(i.clone());
        }
    }
    let stale = best.map(|(i, _)| i);
    if st
        .last_failure
        .is_some_and(|f| f <= now && now - f < backoff)
    {
        return stale;
    }
    if stale.is_some() {
        if !st.refreshing {
            st.refreshing = true;
            let state = state.clone();
            let dir = dir.to_owned();
            tokio::spawn(async move {
                let fetched = download_and_load(&dir, fetch, timeout).await;
                let mut st = state.lock().await;
                st.refreshing = false;
                match fetched {
                    Some(f) => {
                        st.index = Some(f);
                        st.last_failure = None;
                    }
                    None => st.last_failure = Some(now),
                }
            });
        }
        return stale;
    }
    // Nothing cached: wait for the download (the lock serialises concurrent callers)
    match download_and_load(dir, fetch, timeout).await {
        Some((i, at)) => {
            st.index = Some((i.clone(), at));
            st.last_failure = None;
            Some(i)
        }
        None => {
            st.last_failure = Some(now);
            None
        }
    }
}

async fn get_index_with_timeout(
    dir: &Path,
    now: i64,
    fetch: impl Future<Output = Result<()>> + Send + 'static,
    timeout: Duration,
) -> Option<Arc<LogoIndex>> {
    let state = Arc::new(Mutex::new(State::default()));
    get_index_in(&state, dir, now, fetch, timeout, FAILURE_BACKOFF_SECS).await
}

pub async fn get_index_with(
    dir: &Path,
    now: i64,
    fetch: impl Future<Output = Result<()>> + Send + 'static,
) -> Option<Arc<LogoIndex>> {
    get_index_with_timeout(dir, now, fetch, FETCH_TIMEOUT).await
}

pub async fn get_index() -> Option<Arc<LogoIndex>> {
    let dir = match cache_dir() {
        Ok(d) => d,
        Err(e) => {
            crate::log::log(format!("logo catalogue dir: {e:?}"));
            return None;
        }
    };
    let now = chrono::Utc::now().timestamp();
    get_index_in(
        &STATE,
        &dir,
        now,
        {
            let d = dir.clone();
            async move { fetch_into(&d).await }
        },
        FETCH_TIMEOUT,
        FAILURE_BACKOFF_SECS,
    )
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    const NOW: i64 = 2_000_000_000;

    fn write_fixture(dir: &Path, fetched_at: i64) {
        std::fs::write(
            dir.join(CHANNELS_FILE),
            r#"[{"id":"TF1.fr","name":"TF1","country":"FR","closed":null}]"#,
        )
        .unwrap();
        std::fs::write(
            dir.join(LOGOS_FILE),
            r#"[{"channel":"TF1.fr","feed":null,"in_use":true,"width":100,"height":100,"format":"PNG","url":"https://x/tf1.png"}]"#,
        )
        .unwrap();
        std::fs::write(
            dir.join(META_FILE),
            format!(r#"{{"fetched_at":{fetched_at}}}"#),
        )
        .unwrap();
    }

    #[test]
    fn freshness() {
        assert!(is_fresh(NOW - 6 * 86400, NOW));
        assert!(!is_fresh(NOW - 8 * 86400, NOW));
    }

    #[test]
    fn load_cached_requires_all_files() {
        let d = tempfile::tempdir().unwrap();
        assert!(load_cached(d.path()).is_none());
        write_fixture(d.path(), NOW);
        assert!(load_cached(d.path()).is_some());
        std::fs::remove_file(d.path().join(META_FILE)).unwrap();
        assert!(load_cached(d.path()).is_none());
    }

    #[tokio::test]
    async fn fresh_cache_never_polls_fetch() {
        let d = tempfile::tempdir().unwrap();
        write_fixture(d.path(), NOW - 86400);
        let fetch = async { panic!("fetch must not be polled") };
        let idx = get_index_with(d.path(), NOW, fetch).await;
        assert!(idx.is_some());
    }

    #[tokio::test]
    async fn stale_cache_with_failing_fetch_is_returned() {
        let d = tempfile::tempdir().unwrap();
        write_fixture(d.path(), NOW - 30 * 86400);
        let idx = get_index_with(d.path(), NOW, async { Err(anyhow::anyhow!("offline")) }).await;
        assert!(idx.is_some());
    }

    #[tokio::test]
    async fn no_cache_with_failing_fetch_is_none() {
        let d = tempfile::tempdir().unwrap();
        let idx = get_index_with(d.path(), NOW, async { Err(anyhow::anyhow!("offline")) }).await;
        assert!(idx.is_none());
    }

    #[tokio::test]
    async fn no_cache_fetch_writes_fixtures() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().to_owned();
        let idx = get_index_with(d.path(), NOW, async move {
            write_fixture(&p, NOW);
            Ok(())
        })
        .await
        .unwrap();
        assert_eq!(idx.find("TF1").as_deref(), Some("https://x/tf1.png"));
    }

    #[tokio::test]
    async fn slow_fetch_times_out() {
        let d = tempfile::tempdir().unwrap();
        let idx = get_index_with_timeout(
            d.path(),
            NOW,
            async {
                tokio::time::sleep(Duration::from_secs(5)).await;
                Ok(())
            },
            Duration::from_millis(50),
        )
        .await;
        assert!(idx.is_none());
    }

    #[test]
    fn future_fetched_at_is_stale() {
        assert!(!is_fresh(NOW + 10, NOW));
    }

    #[test]
    fn commit_rejects_non_array_and_keeps_previous_cache() {
        let d = tempfile::tempdir().unwrap();
        write_fixture(d.path(), 42);
        assert!(commit(d.path(), b"{}", b"[]", NOW).is_err());
        assert!(commit(d.path(), b"[]", b"\"x\"", NOW).is_err());
        assert_eq!(read_meta(d.path()), Some(42));
        assert!(load_cached(d.path()).is_some());
        commit(d.path(), b"[]", b"[]", NOW).unwrap();
        assert_eq!(read_meta(d.path()), Some(NOW));
    }

    #[tokio::test]
    async fn stale_cache_with_timeout_is_returned() {
        let d = tempfile::tempdir().unwrap();
        write_fixture(d.path(), NOW - 30 * 86400);
        let idx = get_index_with_timeout(
            d.path(),
            NOW,
            async {
                tokio::time::sleep(Duration::from_secs(5)).await;
                Ok(())
            },
            Duration::from_millis(50),
        )
        .await;
        assert!(idx.is_some());
    }

    #[tokio::test]
    async fn failed_fetch_backs_off() {
        let d = tempfile::tempdir().unwrap();
        let state = Arc::new(Mutex::new(State::default()));
        let t = Duration::from_secs(1);
        let r = get_index_in(
            &state,
            d.path(),
            NOW,
            async { Err(anyhow::anyhow!("offline")) },
            t,
            600,
        )
        .await;
        assert!(r.is_none());
        let r = get_index_in(
            &state,
            d.path(),
            NOW + 60,
            async { panic!("must not refetch") },
            t,
            600,
        )
        .await;
        assert!(r.is_none());
        // after the backoff, fetch is attempted again
        let p = d.path().to_owned();
        let r = get_index_in(
            &state,
            d.path(),
            NOW + 601,
            async move {
                write_fixture(&p, NOW + 601);
                Ok(())
            },
            t,
            600,
        )
        .await;
        assert!(r.is_some());
    }

    #[tokio::test]
    async fn session_index_is_reused_and_survives_missing_disk() {
        let d = tempfile::tempdir().unwrap();
        write_fixture(d.path(), NOW);
        let state = Arc::new(Mutex::new(State::default()));
        let t = Duration::from_secs(1);
        let a = get_index_in(&state, d.path(), NOW, async { panic!("no fetch") }, t, 600)
            .await
            .unwrap();
        let b = get_index_in(&state, d.path(), NOW, async { panic!("no fetch") }, t, 600)
            .await
            .unwrap();
        assert!(Arc::ptr_eq(&a, &b));
        // stale memory + vanished disk cache + failing fetch: keep memory
        std::fs::remove_file(d.path().join(META_FILE)).unwrap();
        let later = NOW + 30 * 86400;
        let c = get_index_in(
            &state,
            d.path(),
            later,
            async { Err(anyhow::anyhow!("offline")) },
            t,
            600,
        )
        .await
        .unwrap();
        assert!(Arc::ptr_eq(&a, &c));
    }

    #[tokio::test]
    async fn stale_cache_returns_immediately_and_refreshes_in_background() {
        let d = tempfile::tempdir().unwrap();
        write_fixture(d.path(), NOW - 30 * 86400);
        let state = Arc::new(Mutex::new(State::default()));
        let gate = Arc::new(tokio::sync::Notify::new());
        let (p, g) = (d.path().to_owned(), gate.clone());
        let fetch = async move {
            g.notified().await;
            write_fixture(&p, NOW);
            Ok(())
        };
        // the fetch cannot finish until the gate opens: the call must not wait for it
        let first = tokio::time::timeout(
            Duration::from_millis(500),
            get_index_in(&state, d.path(), NOW, fetch, Duration::from_secs(5), 600),
        )
        .await
        .expect("stale cache must not block on the fetch")
        .unwrap();
        // a second caller while the refresh runs does not start another fetch
        let second = get_index_in(&state, d.path(), NOW, async { panic!("single fetch") }, Duration::from_secs(5), 600)
            .await
            .unwrap();
        assert!(Arc::ptr_eq(&first, &second));
        gate.notify_one();
        let mut refreshed = None;
        for _ in 0..100 {
            tokio::time::sleep(Duration::from_millis(20)).await;
            let r = get_index_in(&state, d.path(), NOW, async { panic!("no refetch") }, Duration::from_secs(5), 600)
                .await
                .unwrap();
            if !Arc::ptr_eq(&r, &first) {
                refreshed = Some(r);
                break;
            }
        }
        assert!(refreshed.is_some(), "refreshed index never became visible");
    }
}
