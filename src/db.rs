use std::path::Path;
use std::str::FromStr;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions};
use sqlx::{FromRow, SqlitePool};

use crate::error::AppError;

#[derive(Debug, Clone, Serialize, FromRow)]
pub struct SessionAccountSummary {
    pub slot_index: i64,
    pub email: String,
    pub display_name: String,
    pub jmap_account_id: String,
}

#[derive(Debug, Clone, FromRow)]
pub struct SessionAccountRecord {
    pub slot_index: i64,
    pub email: String,
    pub display_name: String,
    pub jmap_account_id: String,
    pub encrypted_secret: Vec<u8>,
}

pub fn now_unix() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

/// Initializes SQLite pool in WAL mode with foreign keys enabled and runs embedded migrations.
/// Automatically creates the parent directory for file-backed SQLite URLs if missing.
pub async fn init_pool(database_url: &str) -> Result<SqlitePool, sqlx::Error> {
    ensure_sqlite_parent_dir(database_url);

    let options = SqliteConnectOptions::from_str(database_url)?
        .create_if_missing(true)
        .journal_mode(SqliteJournalMode::Wal)
        .foreign_keys(true);

    let pool = SqlitePoolOptions::new()
        .max_connections(10)
        .connect_with(options)
        .await?;

    sqlx::migrate!("./migrations").run(&pool).await?;

    Ok(pool)
}

fn ensure_sqlite_parent_dir(database_url: &str) {
    let without_scheme = database_url
        .strip_prefix("sqlite://")
        .or_else(|| database_url.strip_prefix("sqlite:"))
        .unwrap_or(database_url);
    let path_part = without_scheme.split('?').next().unwrap_or("");
    if path_part.is_empty() || path_part == ":memory:" {
        return;
    }
    if let Some(parent) = Path::new(path_part).parent() {
        if !parent.as_os_str().is_empty() {
            let _ = std::fs::create_dir_all(parent);
        }
    }
}

pub async fn create_browser_session(
    pool: &SqlitePool,
    session_id_hash: &str,
    ttl_days: i64,
) -> Result<(), AppError> {
    let now = now_unix();
    let expires_at = now + ttl_days * 86_400;
    sqlx::query(
        "INSERT INTO browser_sessions (id, created_at, last_seen_at, expires_at) VALUES (?, ?, ?, ?)",
    )
    .bind(session_id_hash)
    .bind(now)
    .bind(now)
    .bind(expires_at)
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn session_exists_and_valid(
    pool: &SqlitePool,
    session_id_hash: &str,
) -> Result<bool, AppError> {
    let now = now_unix();
    let row: Option<(i64,)> =
        sqlx::query_as("SELECT expires_at FROM browser_sessions WHERE id = ? AND expires_at > ?")
            .bind(session_id_hash)
            .bind(now)
            .fetch_optional(pool)
            .await?;

    if row.is_some() {
        let _ = sqlx::query("UPDATE browser_sessions SET last_seen_at = ? WHERE id = ?")
            .bind(now)
            .bind(session_id_hash)
            .execute(pool)
            .await;
        Ok(true)
    } else {
        Ok(false)
    }
}

pub async fn upsert_session_account(
    pool: &SqlitePool,
    session_id_hash: &str,
    email: &str,
    display_name: &str,
    jmap_account_id: &str,
    encrypted_secret: &[u8],
) -> Result<SessionAccountSummary, AppError> {
    let now = now_unix();
    let mut tx = pool.begin().await?;

    // Check if this email already exists in the current browser session
    let existing: Option<(i64,)> = sqlx::query_as(
        "SELECT slot_index FROM session_accounts WHERE session_id = ? AND email = ?",
    )
    .bind(session_id_hash)
    .bind(email)
    .fetch_optional(&mut *tx)
    .await?;

    let slot_index = if let Some((existing_slot,)) = existing {
        sqlx::query(
            "UPDATE session_accounts
             SET display_name = ?, jmap_account_id = ?, encrypted_secret = ?
             WHERE session_id = ? AND slot_index = ?",
        )
        .bind(display_name)
        .bind(jmap_account_id)
        .bind(encrypted_secret)
        .bind(session_id_hash)
        .bind(existing_slot)
        .execute(&mut *tx)
        .await?;
        existing_slot
    } else {
        // Find lowest non-negative unused slot_index (0, 1, 2, ...)
        let used_slots: Vec<(i64,)> = sqlx::query_as(
            "SELECT slot_index FROM session_accounts WHERE session_id = ? ORDER BY slot_index ASC",
        )
        .bind(session_id_hash)
        .fetch_all(&mut *tx)
        .await?;

        let mut next_slot = 0i64;
        for (slot,) in used_slots {
            if slot == next_slot {
                next_slot += 1;
            } else if slot > next_slot {
                break;
            }
        }

        sqlx::query(
            "INSERT INTO session_accounts
             (session_id, slot_index, email, display_name, jmap_account_id, encrypted_secret, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(session_id_hash)
        .bind(next_slot)
        .bind(email)
        .bind(display_name)
        .bind(jmap_account_id)
        .bind(encrypted_secret)
        .bind(now)
        .execute(&mut *tx)
        .await?;

        next_slot
    };

    tx.commit().await?;

    Ok(SessionAccountSummary {
        slot_index,
        email: email.to_string(),
        display_name: display_name.to_string(),
        jmap_account_id: jmap_account_id.to_string(),
    })
}

pub async fn list_session_accounts(
    pool: &SqlitePool,
    session_id_hash: &str,
) -> Result<Vec<SessionAccountSummary>, AppError> {
    let rows = sqlx::query_as::<_, SessionAccountSummary>(
        "SELECT slot_index, email, display_name, jmap_account_id
         FROM session_accounts
         WHERE session_id = ?
         ORDER BY slot_index ASC",
    )
    .bind(session_id_hash)
    .fetch_all(pool)
    .await?;
    Ok(rows)
}

pub async fn list_session_account_records(
    pool: &SqlitePool,
    session_id_hash: &str,
) -> Result<Vec<SessionAccountRecord>, AppError> {
    let rows = sqlx::query_as::<_, SessionAccountRecord>(
        "SELECT slot_index, email, display_name, jmap_account_id, encrypted_secret
         FROM session_accounts
         WHERE session_id = ?
         ORDER BY slot_index ASC",
    )
    .bind(session_id_hash)
    .fetch_all(pool)
    .await?;
    Ok(rows)
}

pub async fn get_session_account_by_slot(
    pool: &SqlitePool,
    session_id_hash: &str,
    slot_index: i64,
) -> Result<Option<SessionAccountRecord>, AppError> {
    let now = now_unix();
    let row = sqlx::query_as::<_, SessionAccountRecord>(
        "SELECT sa.slot_index, sa.email, sa.display_name, sa.jmap_account_id, sa.encrypted_secret
         FROM session_accounts sa
         INNER JOIN browser_sessions bs ON bs.id = sa.session_id
         WHERE sa.session_id = ? AND sa.slot_index = ? AND bs.expires_at > ?",
    )
    .bind(session_id_hash)
    .bind(slot_index)
    .bind(now)
    .fetch_optional(pool)
    .await?;
    Ok(row)
}

/// Removes a single account slot. Returns the number of remaining accounts in this session.
pub async fn delete_session_account_slot(
    pool: &SqlitePool,
    session_id_hash: &str,
    slot_index: i64,
) -> Result<(bool, i64), AppError> {
    let res = sqlx::query("DELETE FROM session_accounts WHERE session_id = ? AND slot_index = ?")
        .bind(session_id_hash)
        .bind(slot_index)
        .execute(pool)
        .await?;

    let remaining: (i64,) =
        sqlx::query_as("SELECT COUNT(*) FROM session_accounts WHERE session_id = ?")
            .bind(session_id_hash)
            .fetch_one(pool)
            .await?;

    if remaining.0 == 0 {
        sqlx::query("DELETE FROM browser_sessions WHERE id = ?")
            .bind(session_id_hash)
            .execute(pool)
            .await?;
    }

    Ok((res.rows_affected() > 0, remaining.0))
}

pub async fn delete_browser_session(
    pool: &SqlitePool,
    session_id_hash: &str,
) -> Result<(), AppError> {
    sqlx::query("DELETE FROM browser_sessions WHERE id = ?")
        .bind(session_id_hash)
        .execute(pool)
        .await?;
    Ok(())
}

pub async fn update_session_account_display_name(
    pool: &SqlitePool,
    session_id_hash: &str,
    slot_index: i64,
    display_name: &str,
) -> Result<(), AppError> {
    sqlx::query(
        "UPDATE session_accounts SET display_name = ? WHERE session_id = ? AND slot_index = ?",
    )
    .bind(display_name)
    .bind(session_id_hash)
    .bind(slot_index)
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn prune_expired_sessions(pool: &SqlitePool) -> Result<u64, sqlx::Error> {
    let now = now_unix();
    let res = sqlx::query("DELETE FROM browser_sessions WHERE expires_at <= ?")
        .bind(now)
        .execute(pool)
        .await?;
    Ok(res.rows_affected())
}
