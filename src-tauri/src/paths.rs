//! Where the app keeps its files, and the takeover of the database it used to share with Fred TV.

use std::path::{Path, PathBuf};
use std::time::Duration;

use anyhow::{Context, Result};
use directories::ProjectDirs;
use rusqlite::{Connection, ErrorCode, OpenFlags, backup::Backup};

use crate::log::log;

pub const DB_NAME: &str = "db.sqlite";

/// Must stay in line with `identifier` in tauri.conf.json.
pub fn project_dirs() -> Result<ProjectDirs> {
    ProjectDirs::from("io.github", "maxenceboissieux", "opentv-enhanced")
        .context("project dir not found")
}

/// Fred TV's folders, also used by this app up to 2.0.0.
fn legacy_project_dirs() -> Result<ProjectDirs> {
    ProjectDirs::from("dev", "fredol", "open-tv").context("legacy project dir not found")
}

pub fn db_path() -> Result<PathBuf> {
    Ok(project_dirs()?.data_dir().join(DB_NAME))
}

/// First launch under the app's own identity: starts from a copy of the shared database,
/// so sources, favorites and settings follow. The original is left as it is for Fred TV.
pub fn import_legacy_db() -> Result<()> {
    let from = legacy_project_dirs()?.data_dir().join(DB_NAME);
    let imported = copy_db(&from, &db_path()?)?;
    if imported {
        eprintln!("Database copied from {}", from.display());
    }
    Ok(())
}

/// Returns whether a copy was made: never over an existing database, and a file SQLite
/// cannot read is skipped, it must not keep the app from starting.
fn copy_db(from: &Path, to: &Path) -> Result<bool> {
    if to.exists() || !from.exists() {
        return Ok(false);
    }
    let dir = to.parent().context("database path has no parent")?;
    std::fs::create_dir_all(dir)?;
    // Under another name until complete: an interrupted copy must not pass for the database
    let part = dir.join(format!("{DB_NAME}.{}.part", std::process::id()));
    _ = std::fs::remove_file(&part);
    let copied = backup(from, &part);
    if let Err(e) = copied {
        _ = std::fs::remove_file(&part);
        if is_unreadable(&e) {
            log(format!("Fred TV's database is unreadable, not imported: {e:?}"));
            return Ok(false);
        }
        return Err(e).context("Failed to copy Fred TV's database");
    }
    std::fs::rename(&part, to)?;
    Ok(true)
}

/// SQLite's own backup, right even if Fred TV is open and writing.
fn backup(from: &Path, to: &Path) -> Result<()> {
    // Writable, to recover a journal left by a crash, but never created
    let from = Connection::open_with_flags(from, OpenFlags::SQLITE_OPEN_READ_WRITE)?;
    from.busy_timeout(Duration::from_secs(5))?;
    let mut to = Connection::open(to)?;
    Backup::new(&from, &mut to)?.run_to_completion(10_000, Duration::from_millis(1), None)?;
    Ok(())
}

fn is_unreadable(e: &anyhow::Error) -> bool {
    matches!(
        e.downcast_ref::<rusqlite::Error>()
            .and_then(|e| e.sqlite_error_code()),
        Some(ErrorCode::NotADatabase | ErrorCode::DatabaseCorrupt)
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn legacy(dir: &Path) -> PathBuf {
        let path = dir.join("old").join(DB_NAME);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        let conn = Connection::open(&path).unwrap();
        conn.execute_batch(
            "CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);
            INSERT INTO settings VALUES ('defaultCountry', 'FR');
            PRAGMA user_version = 13;",
        )
        .unwrap();
        path
    }

    fn files(dir: &Path) -> Vec<String> {
        std::fs::read_dir(dir)
            .unwrap()
            .map(|f| f.unwrap().file_name().to_string_lossy().to_string())
            .collect()
    }

    #[test]
    fn copies_the_shared_database_and_keeps_the_original() {
        let dir = tempfile::tempdir().unwrap();
        let from = legacy(dir.path());
        let before = std::fs::read(&from).unwrap();
        let to = dir.path().join("new").join("data").join(DB_NAME);

        assert!(copy_db(&from, &to).unwrap());

        let conn = Connection::open(&to).unwrap();
        let country: String = conn
            .query_row("SELECT value FROM settings", [], |r| r.get(0))
            .unwrap();
        let version: i64 = conn
            .query_row("PRAGMA user_version", [], |r| r.get(0))
            .unwrap();
        assert_eq!((country.as_str(), version), ("FR", 13));
        assert_eq!(std::fs::read(&from).unwrap(), before);
        assert_eq!(files(to.parent().unwrap()), [DB_NAME]);
    }

    #[test]
    fn never_replaces_the_app_s_own_database() {
        let dir = tempfile::tempdir().unwrap();
        let from = legacy(dir.path());
        let to = dir.path().join(DB_NAME);
        std::fs::write(&to, "mine").unwrap();
        assert!(!copy_db(&from, &to).unwrap());
        assert_eq!(std::fs::read(&to).unwrap(), b"mine");
    }

    #[test]
    fn starts_fresh_without_a_usable_database() {
        let dir = tempfile::tempdir().unwrap();
        let to = dir.path().join("new").join(DB_NAME);
        let from = dir.path().join(DB_NAME);
        assert!(!copy_db(&from, &to).unwrap());

        std::fs::write(&from, "not a database at all, ".repeat(100)).unwrap();
        assert!(!copy_db(&from, &to).unwrap());
        assert!(files(to.parent().unwrap()).is_empty());
    }

    #[test]
    fn folders_match_the_bundle_identifier() {
        let conf: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let identifier = conf["identifier"].as_str().unwrap();
        assert_eq!(identifier, "io.github.maxenceboissieux.opentv-enhanced");
        #[cfg(target_os = "macos")]
        assert!(project_dirs().unwrap().data_dir().ends_with(identifier));
    }
}
