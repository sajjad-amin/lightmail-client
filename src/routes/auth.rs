use axum::{
    Json,
    extract::{Path, State},
    http::HeaderMap,
};
use axum_extra::extract::cookie::{Cookie, CookieJar, SameSite};
use serde::{Deserialize, Serialize};
use time::Duration;

use crate::{
    config::Config,
    crypto::{decrypt_secret, encrypt_secret, generate_session_token, hash_session_token},
    db::{
        SessionAccountSummary, create_browser_session, delete_browser_session,
        delete_session_account_slot, list_session_accounts, session_exists_and_valid,
        upsert_session_account,
    },
    error::AppError,
    state::AppState,
};

pub const SESSION_COOKIE_NAME: &str = "lightmail_session";

#[derive(Deserialize)]
pub struct LoginRequest {
    pub email: String,
    pub password: String,
}

#[derive(Serialize)]
pub struct AccountsListResponse {
    pub accounts: Vec<SessionAccountSummary>,
}

#[derive(Serialize)]
pub struct LoginResponse {
    pub account: SessionAccountSummary,
    pub accounts: Vec<SessionAccountSummary>,
}

#[derive(Serialize)]
pub struct LogoutSlotResponse {
    pub removed: bool,
    pub remaining: i64,
}

#[derive(Serialize)]
pub struct OkResponse {
    pub ok: bool,
}

fn cookie_path(config: &Config) -> String {
    if config.app_base_path.is_empty() {
        "/".to_string()
    } else {
        config.app_base_path.clone()
    }
}

fn build_session_cookie(config: &Config, raw_token: String) -> Cookie<'static> {
    Cookie::build((SESSION_COOKIE_NAME, raw_token))
        .path(cookie_path(config))
        .http_only(true)
        .same_site(SameSite::Lax)
        .secure(config.cookie_secure)
        .max_age(Duration::days(config.session_ttl_days))
        .build()
}

fn build_removal_cookie(config: &Config) -> Cookie<'static> {
    Cookie::build((SESSION_COOKIE_NAME, ""))
        .path(cookie_path(config))
        .http_only(true)
        .same_site(SameSite::Lax)
        .secure(config.cookie_secure)
        .max_age(Duration::ZERO)
        .build()
}

pub async fn list_accounts(
    State(state): State<AppState>,
    jar: CookieJar,
) -> Result<Json<AccountsListResponse>, AppError> {
    let Some(cookie) = jar.get(SESSION_COOKIE_NAME) else {
        return Ok(Json(AccountsListResponse { accounts: vec![] }));
    };

    let hash = hash_session_token(cookie.value());
    if !session_exists_and_valid(&state.db, &hash).await? {
        return Ok(Json(AccountsListResponse { accounts: vec![] }));
    }

    let accounts = list_session_accounts(&state.db, &hash).await?;
    Ok(Json(AccountsListResponse { accounts }))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountUnreadItem {
    pub slot_index: i64,
    pub inbox_unread_threads: Option<u64>,
    pub inbox_unread_emails: Option<u64>,
}

#[derive(Serialize)]
pub struct AccountsUnreadResponse {
    pub accounts: Vec<AccountUnreadItem>,
}

pub async fn accounts_unread(
    State(state): State<AppState>,
    jar: CookieJar,
) -> Result<Json<AccountsUnreadResponse>, AppError> {
    let Some(cookie) = jar.get(SESSION_COOKIE_NAME) else {
        return Ok(Json(AccountsUnreadResponse { accounts: vec![] }));
    };

    let hash = hash_session_token(cookie.value());
    if !session_exists_and_valid(&state.db, &hash).await? {
        return Ok(Json(AccountsUnreadResponse { accounts: vec![] }));
    }

    let records = crate::db::list_session_account_records(&state.db, &hash).await?;
    let futures = records.into_iter().map(|rec| {
        let state = state.clone();
        async move {
            let Ok(secret_bytes) =
                decrypt_secret(&state.config.session_encryption_key, &rec.encrypted_secret)
            else {
                return AccountUnreadItem {
                    slot_index: rec.slot_index,
                    inbox_unread_threads: None,
                    inbox_unread_emails: None,
                };
            };
            let Ok(password) = String::from_utf8(secret_bytes) else {
                return AccountUnreadItem {
                    slot_index: rec.slot_index,
                    inbox_unread_threads: None,
                    inbox_unread_emails: None,
                };
            };

            let res = tokio::time::timeout(
                std::time::Duration::from_secs(6),
                state.jmap.fetch_inbox_unread(&rec.email, &password),
            )
            .await;

            match res {
                Ok(Ok((threads, emails))) => AccountUnreadItem {
                    slot_index: rec.slot_index,
                    inbox_unread_threads: Some(threads),
                    inbox_unread_emails: Some(emails),
                },
                _ => AccountUnreadItem {
                    slot_index: rec.slot_index,
                    inbox_unread_threads: None,
                    inbox_unread_emails: None,
                },
            }
        }
    });

    let accounts = futures_util::future::join_all(futures).await;
    Ok(Json(AccountsUnreadResponse { accounts }))
}

pub async fn login(
    State(state): State<AppState>,
    headers: HeaderMap,
    jar: CookieJar,
    Json(payload): Json<LoginRequest>,
) -> Result<(CookieJar, Json<LoginResponse>), AppError> {
    let client_ip = crate::security::extract_client_ip(&headers);
    if let Err(retry_after) = state.rate_limiter.check_and_record(&client_ip) {
        return Err(AppError::TooManyRequests(retry_after));
    }

    let email = payload.email.trim().to_lowercase();
    if email.is_empty() || payload.password.is_empty() {
        return Err(AppError::BadRequest(
            "Email and password are required.".into(),
        ));
    }

    // Verify live against JMAP server (never stores invalid credentials)
    let verified = state
        .jmap
        .verify_credentials(&email, &payload.password)
        .await?;

    let encrypted_secret = encrypt_secret(
        &state.config.session_encryption_key,
        payload.password.as_bytes(),
    )?;

    // Reuse existing valid browser session if present, else create a new one
    let (updated_jar, session_hash) = match jar.get(SESSION_COOKIE_NAME) {
        Some(existing_cookie) => {
            let existing_hash = hash_session_token(existing_cookie.value());
            if session_exists_and_valid(&state.db, &existing_hash).await? {
                (jar, existing_hash)
            } else {
                let raw_token = generate_session_token();
                let new_hash = hash_session_token(&raw_token);
                create_browser_session(&state.db, &new_hash, state.config.session_ttl_days).await?;
                (
                    jar.add(build_session_cookie(&state.config, raw_token)),
                    new_hash,
                )
            }
        }
        None => {
            let raw_token = generate_session_token();
            let new_hash = hash_session_token(&raw_token);
            create_browser_session(&state.db, &new_hash, state.config.session_ttl_days).await?;
            (
                jar.add(build_session_cookie(&state.config, raw_token)),
                new_hash,
            )
        }
    };

    let account = upsert_session_account(
        &state.db,
        &session_hash,
        &email,
        &verified.display_name,
        &verified.jmap_account_id,
        &encrypted_secret,
    )
    .await?;

    let accounts = list_session_accounts(&state.db, &session_hash).await?;

    Ok((updated_jar, Json(LoginResponse { account, accounts })))
}

pub async fn logout_slot(
    State(state): State<AppState>,
    jar: CookieJar,
    Path(slot): Path<i64>,
) -> Result<(CookieJar, Json<LogoutSlotResponse>), AppError> {
    let Some(cookie) = jar.get(SESSION_COOKIE_NAME) else {
        return Err(AppError::Unauthenticated);
    };

    let hash = hash_session_token(cookie.value());
    if !session_exists_and_valid(&state.db, &hash).await? {
        return Err(AppError::Unauthenticated);
    }

    let (removed, remaining) = delete_session_account_slot(&state.db, &hash, slot).await?;
    let updated_jar = if remaining == 0 {
        jar.add(build_removal_cookie(&state.config))
    } else {
        jar
    };

    Ok((updated_jar, Json(LogoutSlotResponse { removed, remaining })))
}

pub async fn logout_all(
    State(state): State<AppState>,
    jar: CookieJar,
) -> Result<(CookieJar, Json<OkResponse>), AppError> {
    if let Some(cookie) = jar.get(SESSION_COOKIE_NAME) {
        let hash = hash_session_token(cookie.value());
        delete_browser_session(&state.db, &hash).await?;
    }

    let updated_jar = jar.add(build_removal_cookie(&state.config));
    Ok((updated_jar, Json(OkResponse { ok: true })))
}

/// Helper used by authenticated `/api/u/:slot/...` routes to resolve `(email, password)` from SQLite.
pub async fn resolve_slot_credentials(
    state: &AppState,
    jar: &CookieJar,
    slot: i64,
) -> Result<(String, String), AppError> {
    let (email, password, _, _) = resolve_slot_with_session(state, jar, slot).await?;
    Ok((email, password))
}

/// Resolves `(email, password, session_hash, display_name)` for the given slot.
pub async fn resolve_slot_with_session(
    state: &AppState,
    jar: &CookieJar,
    slot: i64,
) -> Result<(String, String, String, String), AppError> {
    let Some(cookie) = jar.get(SESSION_COOKIE_NAME) else {
        return Err(AppError::Unauthenticated);
    };
    let hash = hash_session_token(cookie.value());

    let record = crate::db::get_session_account_by_slot(&state.db, &hash, slot)
        .await?
        .ok_or_else(|| AppError::NotFound(format!("Account slot {slot} not found in session")))?;

    let secret_bytes = decrypt_secret(
        &state.config.session_encryption_key,
        &record.encrypted_secret,
    )?;
    let password = String::from_utf8(secret_bytes)
        .map_err(|_| AppError::Internal("stored credential is not valid UTF-8".into()))?;

    Ok((record.email, password, hash, record.display_name))
}
