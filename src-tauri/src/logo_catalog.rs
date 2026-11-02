//! On-disk + in-memory cache of the iptv-org channels/logos catalogue.

use crate::logos::{IptvChannel, IptvLogo, LogoIndex};
use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};
use std::future::Future;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::Mutex;

const CHANNELS_URL: &str = "https://iptv-org.github.io/api/channels.json";
const LOGOS_URL: &str = "https://iptv-org.github.io/api/logos.json";
const MAX_AGE_SECS: i64 = 7 * 86400;
const FETCH_TIMEOUT: Duration = Duration::from_secs(30);

const CHANNELS_FILE: &str = "channels.json";
const LOGOS_FILE: &str = "logos.json";
const META_FILE: &str = "meta.json";

#[derive(Serialize, Deserialize)]
struct Meta {
    fetched_at: i64,
}

/// In-memory index for the session, with the `fetched_at` it was built from.
static INDEX: Mutex<Option<(Arc<LogoIndex>, i64)>> = Mutex::const_new(None);

pub fn cache_dir() -> Result<PathBuf> {
    let dir = directories::ProjectDirs::from("dev", "fredol", "open-tv")
        .context("no project dirs")?
        .cache_dir()
        .join("iptv-org");
    std::fs::create_dir_all(&dir)?;
    Ok(dir)
}

pub fn is_fresh(fetched_at: i64, now: i64) -> bool {
    now - fetched_at < MAX_AGE_SECS
}

fn read_meta(dir: &Path) -> Option<i64> {
    let bytes = std::fs::read(dir.join(META_FILE)).ok()?;
    serde_json::from_slice::<Meta>(&bytes)
        .ok()
        .map(|m| m.fetched_at)
}

pub fn load_cached(dir: &Path) -> Option<(LogoIndex, i64)> {
    let fetched_at = read_meta(dir)?;
    let channels: Vec<IptvChannel> =
        serde_json::from_slice(&std::fs::read(dir.join(CHANNELS_FILE)).ok()?).ok()?;
    let logos: Vec<IptvLogo> =
        serde_json::from_slice(&std::fs::read(dir.join(LOGOS_FILE)).ok()?).ok()?;
    Some((LogoIndex::build(channels, logos), fetched_at))
}

async fn download_to(client: &reqwest::Client, url: &str, dir: &Path, name: &str) -> Result<()> {
    let bytes = client
        .get(url)
        .send()
        .await?
        .error_for_status()?
        .bytes()
        .await?;
    // refuse to store anything that is not a JSON array
    serde_json::from_slice::<Vec<serde_json::Value>>(&bytes)
        .with_context(|| format!("invalid JSON from {url}"))?;
    let tmp = dir.join(format!("{name}.tmp"));
    std::fs::write(&tmp, &bytes)?;
    std::fs::rename(&tmp, dir.join(name))?;
    Ok(())
}

pub async fn fetch_into(dir: &Path) -> Result<()> {
    std::fs::create_dir_all(dir)?;
    let client = crate::utils::http_client_builder().build()?;
    download_to(&client, CHANNELS_URL, dir, CHANNELS_FILE).await?;
    download_to(&client, LOGOS_URL, dir, LOGOS_FILE).await?;
    // meta last: a partially written cache is never considered valid
    let meta = serde_json::to_vec(&Meta {
        fetched_at: chrono::Utc::now().timestamp(),
    })?;
    let tmp = dir.join(format!("{META_FILE}.tmp"));
    std::fs::write(&tmp, meta)?;
    std::fs::rename(&tmp, dir.join(META_FILE))?;
    Ok(())
}

async fn load_cached_blocking(dir: &Path) -> Option<(LogoIndex, i64)> {
    let dir = dir.to_owned();
    tokio::task::spawn_blocking(move || load_cached(&dir))
        .await
        .ok()
        .flatten()
}

async fn resolve(
    dir: &Path,
    now: i64,
    fetch: impl Future<Output = Result<()>>,
    timeout: Duration,
) -> Option<(LogoIndex, i64)> {
    let cached = load_cached_blocking(dir).await;
    if let Some((_, fetched_at)) = &cached {
        if is_fresh(*fetched_at, now) {
            return cached;
        }
    }
    match tokio::time::timeout(timeout, fetch).await {
        Ok(Ok(())) => {
            if let Some(fresh) = load_cached_blocking(dir).await {
                return Some(fresh);
            }
            crate::log::log("logo catalogue: fetched cache unreadable".to_string());
        }
        Ok(Err(e)) => crate::log::log(format!("logo catalogue fetch failed: {e:?}")),
        Err(_) => crate::log::log("logo catalogue fetch timed out".to_string()),
    }
    cached
}

async fn get_index_with_timeout(
    dir: &Path,
    now: i64,
    fetch: impl Future<Output = Result<()>>,
    timeout: Duration,
) -> Option<LogoIndex> {
    resolve(dir, now, fetch, timeout).await.map(|(i, _)| i)
}

pub async fn get_index_with(
    dir: &Path,
    now: i64,
    fetch: impl Future<Output = Result<()>>,
) -> Option<LogoIndex> {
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
    let mut guard = INDEX.lock().await;
    if let Some((index, mem_at)) = guard.as_ref() {
        let disk_newer = read_meta(&dir).is_some_and(|d| d > *mem_at);
        if is_fresh(*mem_at, now) && !disk_newer {
            return Some(index.clone());
        }
    }
    let (index, at) = resolve(&dir, now, fetch_into(&dir), FETCH_TIMEOUT).await?;
    let index = Arc::new(index);
    *guard = Some((index.clone(), at));
    Some(index)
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
}
