use std::sync::{
    Arc,
    atomic::{AtomicBool, AtomicU64, Ordering},
};

use axum::{
    Json,
    body::Body,
    extract::{Path, Query, Request, State},
    http::{HeaderValue, StatusCode, header},
    response::Response,
};
use axum_extra::extract::cookie::CookieJar;
use futures_util::StreamExt;
use serde::Deserialize;

use crate::{
    error::AppError,
    jmap::{UploadedBlobResponse, build_blob_security_headers},
    routes::auth::resolve_slot_credentials,
    state::AppState,
};

#[derive(Deserialize)]
pub struct BlobQuery {
    pub name: Option<String>,
    pub r#type: Option<String>,
    pub inline: Option<String>,
}

pub async fn get_blob(
    State(state): State<AppState>,
    jar: CookieJar,
    Path((slot, blob_id)): Path<(i64, String)>,
    Query(query): Query<BlobQuery>,
) -> Result<Response, AppError> {
    let (email, password) = resolve_slot_credentials(&state, &jar, slot).await?;

    let upstream_resp = state
        .jmap
        .open_blob_stream(
            &email,
            &password,
            &blob_id,
            query.name.as_deref(),
            query.r#type.as_deref(),
        )
        .await?;

    let upstream_ct = upstream_resp
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .map(String::from);

    let effective_mime = query.r#type.as_deref().or(upstream_ct.as_deref());
    let allow_inline = query.inline.as_deref() == Some("1");

    let (safe_ct, content_disposition) =
        build_blob_security_headers(effective_mime, query.name.as_deref(), allow_inline);

    let content_length = upstream_resp.content_length();
    let stream = upstream_resp.bytes_stream();
    let body = Body::from_stream(stream);

    let mut builder = Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, safe_ct)
        .header(header::CONTENT_DISPOSITION, content_disposition)
        .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
        .header(
            header::CONTENT_SECURITY_POLICY,
            "default-src 'none'; sandbox",
        )
        .header(header::CACHE_CONTROL, "private, max-age=3600");

    if let Some(len) = content_length {
        if let Ok(val) = HeaderValue::from_str(&len.to_string()) {
            builder = builder.header(header::CONTENT_LENGTH, val);
        }
    }

    builder
        .body(body)
        .map_err(|e| AppError::Internal(format!("failed to build blob response: {e}")))
}

#[derive(Deserialize)]
pub struct UploadQuery {
    pub name: Option<String>,
}

pub async fn upload_blob(
    State(state): State<AppState>,
    jar: CookieJar,
    Path(slot): Path<i64>,
    Query(query): Query<UploadQuery>,
    req: Request,
) -> Result<Json<UploadedBlobResponse>, AppError> {
    let (email, password) = resolve_slot_credentials(&state, &jar, slot).await?;

    let content_type = req
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.split(';').next().unwrap_or(s).trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "application/octet-stream".to_string());

    let header_name = req
        .headers()
        .get("x-file-name")
        .and_then(|v| v.to_str().ok())
        .map(|raw| {
            url::form_urlencoded::parse(format!("n={raw}").as_bytes())
                .find(|(k, _)| k == "n")
                .map(|(_, v)| v.into_owned())
                .unwrap_or_else(|| raw.to_string())
        })
        .filter(|s| !s.trim().is_empty());

    let file_name = header_name
        .or_else(|| query.name.filter(|s| !s.trim().is_empty()))
        .unwrap_or_else(|| "attachment".to_string());

    let content_length = req
        .headers()
        .get(header::CONTENT_LENGTH)
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.parse::<u64>().ok());

    let target = state
        .jmap
        .prepare_blob_upload(&email, &password, state.config.max_upload_mb)
        .await?;

    if let Some(len) = content_length {
        if len > target.max_upload_bytes {
            return Err(AppError::PayloadTooLarge(format!(
                "Attachment size exceeds maximum allowed limit ({} MB).",
                state.config.max_upload_mb
            )));
        }
    }

    let max_bytes = target.max_upload_bytes;
    let seen = Arc::new(AtomicU64::new(0));
    let overflowed = Arc::new(AtomicBool::new(false));
    let overflowed_flag = Arc::clone(&overflowed);
    let stream = req.into_body().into_data_stream().map(move |chunk_res| {
        let chunk = chunk_res.map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e))?;
        let new_total = seen.fetch_add(chunk.len() as u64, Ordering::Relaxed) + chunk.len() as u64;
        if new_total > max_bytes {
            overflowed_flag.store(true, Ordering::Relaxed);
            return Err(std::io::Error::new(
                std::io::ErrorKind::InvalidData,
                "payload_too_large",
            ));
        }
        Ok(chunk)
    });

    let body = reqwest::Body::wrap_stream(stream);
    let uploaded = match state
        .jmap
        .upload_blob_stream(
            &target.internal_upload_url,
            &email,
            &password,
            &content_type,
            &file_name,
            body,
        )
        .await
    {
        Ok(res) => res,
        Err(err) => {
            if overflowed.load(Ordering::Relaxed) {
                return Err(AppError::PayloadTooLarge(format!(
                    "Attachment size exceeds maximum allowed limit ({} MB).",
                    state.config.max_upload_mb
                )));
            }
            return Err(err);
        }
    };

    Ok(Json(uploaded))
}
