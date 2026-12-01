use axum::{
    Json,
    body::Body,
    extract::{Path, Query, State},
    http::{StatusCode, header},
    response::Response,
};
use axum_extra::extract::cookie::CookieJar;
use futures_util::StreamExt;
use serde::Deserialize;

use crate::{
    error::AppError,
    jmap::{ThreadDetailResponse, ThreadQueryParams, ThreadsPageResponse},
    routes::auth::resolve_slot_credentials,
    state::AppState,
};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThreadsQuery {
    pub mailbox_id: Option<String>,
    pub q: Option<String>,
    pub from: Option<String>,
    pub to: Option<String>,
    pub subject: Option<String>,
    pub before: Option<String>,
    pub after: Option<String>,
    #[serde(default)]
    pub unread_only: Option<bool>,
    #[serde(default)]
    pub read_only: Option<bool>,
    #[serde(default)]
    pub starred_only: Option<bool>,
    #[serde(default)]
    pub has_attachment: Option<bool>,
    pub min_size: Option<u64>,
    pub max_size: Option<u64>,
    pub scope: Option<String>,
    pub position: Option<u32>,
    pub limit: Option<u32>,
}

pub async fn list_threads(
    State(state): State<AppState>,
    jar: CookieJar,
    Path(slot): Path<i64>,
    Query(query): Query<ThreadsQuery>,
) -> Result<Json<ThreadsPageResponse>, AppError> {
    let (email, password) = resolve_slot_credentials(&state, &jar, slot).await?;
    let params = ThreadQueryParams {
        mailbox_id: query.mailbox_id,
        query: query.q,
        from: query.from,
        to: query.to,
        subject: query.subject,
        before: query.before,
        after: query.after,
        unread_only: query.unread_only.unwrap_or(false),
        read_only: query.read_only.unwrap_or(false),
        starred_only: query.starred_only.unwrap_or(false),
        has_attachment: query.has_attachment.unwrap_or(false),
        min_size: query.min_size,
        max_size: query.max_size,
        scope: query.scope,
        exclude_mailbox_ids: Vec::new(),
        position: query.position.unwrap_or(0),
        limit: query.limit.unwrap_or(30),
    };

    let res = state.jmap.fetch_threads(&email, &password, &params).await?;
    Ok(Json(res))
}

pub async fn get_thread_detail(
    State(state): State<AppState>,
    jar: CookieJar,
    Path((slot, thread_id)): Path<(i64, String)>,
) -> Result<Json<ThreadDetailResponse>, AppError> {
    let (email, password) = resolve_slot_credentials(&state, &jar, slot).await?;
    let res = state
        .jmap
        .fetch_thread_detail(&email, &password, &thread_id)
        .await?;
    Ok(Json(res))
}

#[derive(Deserialize)]
pub struct RawMessageQuery {
    pub download: Option<String>,
}

const MAX_RAW_PREVIEW_BYTES: usize = 2 * 1024 * 1024;

pub async fn get_raw_message(
    State(state): State<AppState>,
    jar: CookieJar,
    Path((slot, email_id)): Path<(i64, String)>,
    Query(query): Query<RawMessageQuery>,
) -> Result<Response, AppError> {
    let (email, password) = resolve_slot_credentials(&state, &jar, slot).await?;
    let (blob_id, subject) = state
        .jmap
        .fetch_message_blob_meta(&email, &password, &email_id)
        .await?;

    let is_download = query.download.as_deref() == Some("1");
    let safe_subject: String = subject
        .chars()
        .take(120)
        .map(|c| {
            if c.is_control() || matches!(c, '"' | '\\' | '/' | ';') {
                '_'
            } else {
                c
            }
        })
        .collect();
    let eml_name = if safe_subject.trim().is_empty() {
        "message.eml".to_string()
    } else {
        format!("{}.eml", safe_subject.trim())
    };

    let upstream = state
        .jmap
        .open_blob_stream(
            &email,
            &password,
            &blob_id,
            Some(&eml_name),
            Some("message/rfc822"),
        )
        .await?;

    if is_download {
        let body = Body::from_stream(upstream.bytes_stream());
        return Response::builder()
            .status(StatusCode::OK)
            .header(header::CONTENT_TYPE, "message/rfc822")
            .header(
                header::CONTENT_DISPOSITION,
                format!("attachment; filename=\"{eml_name}\""),
            )
            .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
            .header(
                header::CONTENT_SECURITY_POLICY,
                "default-src 'none'; sandbox",
            )
            .body(body)
            .map_err(|e| AppError::Internal(format!("failed to stream raw eml: {e}")));
    }

    let mut stream = upstream.bytes_stream();
    let mut buf: Vec<u8> = Vec::new();
    let mut truncated = false;
    while let Some(chunk_res) = stream.next().await {
        let chunk = chunk_res.map_err(|e| AppError::MailServerUnavailable(e.to_string()))?;
        if buf.len() + chunk.len() > MAX_RAW_PREVIEW_BYTES {
            let remaining = MAX_RAW_PREVIEW_BYTES.saturating_sub(buf.len());
            buf.extend_from_slice(&chunk[..remaining]);
            truncated = true;
            break;
        }
        buf.extend_from_slice(&chunk);
    }

    let mut text = String::from_utf8_lossy(&buf).into_owned();
    if truncated {
        text.push_str(
            "\n\n... [Raw preview truncated at 2 MB. Click 'Download .eml' for the full message.]",
        );
    }

    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, "text/plain; charset=utf-8")
        .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
        .header(
            header::CONTENT_SECURITY_POLICY,
            "default-src 'none'; sandbox",
        )
        .body(Body::from(text))
        .map_err(|e| AppError::Internal(format!("failed to build raw preview: {e}")))
}
