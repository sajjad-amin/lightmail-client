use axum::{
    Json,
    extract::{Path, State},
};
use axum_extra::extract::cookie::CookieJar;
use serde::Serialize;

use crate::{
    db::update_session_account_display_name,
    error::AppError,
    jmap::{
        CreateIdentityRequest, DraftRequest, DraftResponse, IdentityItem, SendMessageRequest,
        SendMessageResponse, UpdateIdentityRequest,
    },
    routes::auth::{resolve_slot_credentials, resolve_slot_with_session},
    state::AppState,
};

#[derive(Serialize)]
pub struct IdentitiesResponse {
    pub identities: Vec<IdentityItem>,
}

#[derive(Serialize)]
pub struct IdentityResponse {
    pub identity: IdentityItem,
}

#[derive(Serialize)]
pub struct DeleteDraftResponse {
    pub ok: bool,
}

pub async fn get_identities(
    State(state): State<AppState>,
    jar: CookieJar,
    Path(slot): Path<i64>,
) -> Result<Json<IdentitiesResponse>, AppError> {
    let (email, password, session_hash, current_display) =
        resolve_slot_with_session(&state, &jar, slot).await?;
    let identities = state.jmap.fetch_identities(&email, &password).await?;

    if let Some(primary) = identities
        .iter()
        .find(|i| i.email.eq_ignore_ascii_case(&email))
        .or_else(|| identities.first())
    {
        let trimmed = primary.name.trim();
        if !trimmed.is_empty()
            && (current_display.trim().is_empty() || current_display.eq_ignore_ascii_case(&email))
            && trimmed != current_display
        {
            let _ =
                update_session_account_display_name(&state.db, &session_hash, slot, trimmed).await;
        }
    }

    Ok(Json(IdentitiesResponse { identities }))
}

pub async fn create_identity(
    State(state): State<AppState>,
    jar: CookieJar,
    Path(slot): Path<i64>,
    Json(req): Json<CreateIdentityRequest>,
) -> Result<Json<IdentityResponse>, AppError> {
    let (email, password, session_hash, _) = resolve_slot_with_session(&state, &jar, slot).await?;
    let identity = state.jmap.create_identity(&email, &password, &req).await?;
    let trimmed = identity.name.trim();
    if !trimmed.is_empty() && identity.email.eq_ignore_ascii_case(&email) {
        let _ = update_session_account_display_name(&state.db, &session_hash, slot, trimmed).await;
    }
    Ok(Json(IdentityResponse { identity }))
}

pub async fn update_identity(
    State(state): State<AppState>,
    jar: CookieJar,
    Path((slot, identity_id)): Path<(i64, String)>,
    Json(req): Json<UpdateIdentityRequest>,
) -> Result<Json<IdentityResponse>, AppError> {
    let (email, password, session_hash, _) = resolve_slot_with_session(&state, &jar, slot).await?;
    let identity = state
        .jmap
        .update_identity(&email, &password, &identity_id, &req)
        .await?;
    let trimmed = identity.name.trim();
    if !trimmed.is_empty() && identity.email.eq_ignore_ascii_case(&email) {
        let _ = update_session_account_display_name(&state.db, &session_hash, slot, trimmed).await;
    }
    Ok(Json(IdentityResponse { identity }))
}

pub async fn save_draft(
    State(state): State<AppState>,
    jar: CookieJar,
    Path(slot): Path<i64>,
    Json(req): Json<DraftRequest>,
) -> Result<Json<DraftResponse>, AppError> {
    let (email, password) = resolve_slot_credentials(&state, &jar, slot).await?;
    let resp = state.jmap.save_draft(&email, &password, &req).await?;
    Ok(Json(resp))
}

pub async fn delete_draft(
    State(state): State<AppState>,
    jar: CookieJar,
    Path((slot, email_id)): Path<(i64, String)>,
) -> Result<Json<DeleteDraftResponse>, AppError> {
    let (email, password) = resolve_slot_credentials(&state, &jar, slot).await?;
    state
        .jmap
        .delete_draft(&email, &password, &email_id)
        .await?;
    Ok(Json(DeleteDraftResponse { ok: true }))
}

pub async fn send_message(
    State(state): State<AppState>,
    jar: CookieJar,
    Path(slot): Path<i64>,
    Json(req): Json<SendMessageRequest>,
) -> Result<Json<SendMessageResponse>, AppError> {
    let (email, password) = resolve_slot_credentials(&state, &jar, slot).await?;
    let resp = state.jmap.send_message(&email, &password, &req).await?;
    Ok(Json(resp))
}
