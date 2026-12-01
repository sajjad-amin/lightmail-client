use axum::{
    Json,
    extract::{Path, State},
};
use axum_extra::extract::cookie::CookieJar;
use serde::Serialize;

use crate::{
    error::AppError,
    jmap::{
        CreateMailboxRequest, MailboxItem, MailboxesResponse, ReorderMailboxesRequest,
        ReorderMailboxesResponse, UpdateMailboxRequest,
    },
    routes::auth::resolve_slot_credentials,
    state::AppState,
};

#[derive(Serialize)]
pub struct MailboxResponse {
    pub mailbox: MailboxItem,
}

#[derive(Serialize)]
pub struct DeleteMailboxResponse {
    pub ok: bool,
}

pub async fn get_mailboxes(
    State(state): State<AppState>,
    jar: CookieJar,
    Path(slot): Path<i64>,
) -> Result<Json<MailboxesResponse>, AppError> {
    let (email, password) = resolve_slot_credentials(&state, &jar, slot).await?;
    let res = state
        .jmap
        .fetch_mailboxes_and_quota(&email, &password)
        .await?;
    Ok(Json(res))
}

pub async fn create_mailbox(
    State(state): State<AppState>,
    jar: CookieJar,
    Path(slot): Path<i64>,
    Json(req): Json<CreateMailboxRequest>,
) -> Result<Json<MailboxResponse>, AppError> {
    let (email, password) = resolve_slot_credentials(&state, &jar, slot).await?;
    let mailbox = state.jmap.create_mailbox(&email, &password, &req).await?;
    Ok(Json(MailboxResponse { mailbox }))
}

pub async fn rename_mailbox(
    State(state): State<AppState>,
    jar: CookieJar,
    Path((slot, mailbox_id)): Path<(i64, String)>,
    Json(req): Json<UpdateMailboxRequest>,
) -> Result<Json<MailboxResponse>, AppError> {
    let (email, password) = resolve_slot_credentials(&state, &jar, slot).await?;
    let mailbox = state
        .jmap
        .rename_mailbox(&email, &password, &mailbox_id, &req)
        .await?;
    Ok(Json(MailboxResponse { mailbox }))
}

pub async fn delete_mailbox(
    State(state): State<AppState>,
    jar: CookieJar,
    Path((slot, mailbox_id)): Path<(i64, String)>,
) -> Result<Json<DeleteMailboxResponse>, AppError> {
    let (email, password) = resolve_slot_credentials(&state, &jar, slot).await?;
    state
        .jmap
        .delete_mailbox(&email, &password, &mailbox_id)
        .await?;
    Ok(Json(DeleteMailboxResponse { ok: true }))
}

pub async fn reorder_mailboxes(
    State(state): State<AppState>,
    jar: CookieJar,
    Path(slot): Path<i64>,
    Json(req): Json<ReorderMailboxesRequest>,
) -> Result<Json<ReorderMailboxesResponse>, AppError> {
    let (email, password) = resolve_slot_credentials(&state, &jar, slot).await?;
    let res = state
        .jmap
        .reorder_mailboxes(&email, &password, &req.ordered_ids)
        .await?;
    Ok(Json(res))
}
