use serde_json::Value;

use crate::error::AppError;

use super::{
    JMAP_CORE, JMAP_MAIL, JmapClient, JmapSession, UploadTarget, UploadedBlobResponse,
    rewrite_url_origin, url_encode_component,
};

impl JmapClient {
    pub async fn open_blob_stream(
        &self,
        email: &str,
        password: &str,
        blob_id: &str,
        name: Option<&str>,
        mime_type: Option<&str>,
    ) -> Result<reqwest::Response, AppError> {
        let session = self.fetch_session(email, password).await?;
        let account_id = session
            .primary_accounts
            .get(JMAP_MAIL)
            .cloned()
            .ok_or(AppError::InvalidCredentials)?;

        let safe_name = name.unwrap_or("attachment");
        let safe_type = mime_type.unwrap_or("application/octet-stream");

        let expanded = session
            .download_url
            .replace("{accountId}", &url_encode_component(&account_id))
            .replace("{blobId}", &url_encode_component(blob_id))
            .replace("{name}", &url_encode_component(safe_name))
            .replace("{type}", &url_encode_component(safe_type));

        let internal_download_url = rewrite_url_origin(&expanded, &self.internal_base)?;

        let resp = self
            .stream_http
            .get(&internal_download_url)
            .basic_auth(email, Some(password))
            .send()
            .await
            .map_err(|e| AppError::MailServerUnavailable(e.to_string()))?;

        let status = resp.status();
        if status == reqwest::StatusCode::UNAUTHORIZED || status == reqwest::StatusCode::FORBIDDEN {
            return Err(AppError::InvalidCredentials);
        }
        if status == reqwest::StatusCode::NOT_FOUND {
            return Err(AppError::NotFound("Blob not found".into()));
        }
        if !status.is_success() {
            return Err(AppError::MailServerUnavailable(format!(
                "upstream blob download returned HTTP {status}"
            )));
        }

        Ok(resp)
    }

    pub async fn open_event_stream(
        &self,
        email: &str,
        password: &str,
    ) -> Result<reqwest::Response, AppError> {
        let session = self.fetch_session(email, password).await?;
        let expanded = session
            .event_source_url
            .replace("{types}", "Email,Mailbox,Thread")
            .replace("{closeafter}", "no")
            .replace("{ping}", "25");

        let internal_sse_url = rewrite_url_origin(&expanded, &self.internal_base)?;

        let resp = self
            .stream_http
            .get(&internal_sse_url)
            .basic_auth(email, Some(password))
            .header("Accept", "text/event-stream")
            .send()
            .await
            .map_err(|e| AppError::MailServerUnavailable(e.to_string()))?;

        let status = resp.status();
        if status == reqwest::StatusCode::UNAUTHORIZED || status == reqwest::StatusCode::FORBIDDEN {
            return Err(AppError::InvalidCredentials);
        }
        if !status.is_success() {
            return Err(AppError::MailServerUnavailable(format!(
                "upstream EventSource returned HTTP {status}"
            )));
        }

        Ok(resp)
    }

    pub async fn prepare_blob_upload(
        &self,
        email: &str,
        password: &str,
        max_upload_mb: u64,
    ) -> Result<UploadTarget, AppError> {
        let session = self.fetch_session(email, password).await?;
        let account_id = session
            .primary_accounts
            .get(JMAP_MAIL)
            .cloned()
            .ok_or(AppError::InvalidCredentials)?;

        let expanded = session
            .upload_url
            .replace("{accountId}", &url_encode_component(&account_id));
        let internal_upload_url = rewrite_url_origin(&expanded, &self.internal_base)?;
        let max_upload_bytes = compute_effective_max_upload_bytes(max_upload_mb, &session);

        Ok(UploadTarget {
            internal_upload_url,
            max_upload_bytes,
        })
    }

    pub async fn upload_blob_stream(
        &self,
        target_url: &str,
        email: &str,
        password: &str,
        content_type: &str,
        file_name: &str,
        body: reqwest::Body,
    ) -> Result<UploadedBlobResponse, AppError> {
        let resp = self
            .stream_http
            .post(target_url)
            .basic_auth(email, Some(password))
            .header("Content-Type", content_type)
            .body(body)
            .send()
            .await
            .map_err(|e| {
                let msg = e.to_string();
                if msg.contains("payload_too_large") {
                    AppError::PayloadTooLarge(
                        "Attachment exceeds maximum allowed upload size.".into(),
                    )
                } else {
                    AppError::MailServerUnavailable(msg)
                }
            })?;

        let status = resp.status();
        if status == reqwest::StatusCode::UNAUTHORIZED || status == reqwest::StatusCode::FORBIDDEN {
            return Err(AppError::InvalidCredentials);
        }
        if status == reqwest::StatusCode::PAYLOAD_TOO_LARGE {
            return Err(AppError::PayloadTooLarge(
                "Attachment exceeds maximum allowed upload size.".into(),
            ));
        }
        if status.is_server_error() {
            return Err(AppError::MailServerUnavailable(format!(
                "upstream blob upload returned HTTP {status}"
            )));
        }
        if !status.is_success() {
            return Err(AppError::BadRequest(format!(
                "Blob upload failed with HTTP {status}"
            )));
        }

        let raw: Value = resp.json().await.map_err(|e| {
            AppError::MailServerUnavailable(format!("invalid upload response JSON: {e}"))
        })?;

        let blob_id = raw
            .get("blobId")
            .and_then(|v| v.as_str())
            .ok_or_else(|| {
                AppError::MailServerUnavailable("missing blobId in upload response".into())
            })?
            .to_string();
        let size = raw.get("size").and_then(|v| v.as_u64()).unwrap_or(0);
        let resp_type = raw
            .get("type")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .unwrap_or(content_type)
            .to_string();

        Ok(UploadedBlobResponse {
            blob_id,
            r#type: resp_type,
            size,
            name: file_name.to_string(),
        })
    }
}

/// Computes safe Content-Type and Content-Disposition headers for streamed blobs.
/// Only safe raster images (`png`, `jpeg`, `gif`, `webp`) are ever allowed `inline`.
/// SVG, HTML, PDF, and all other types are forced to `attachment`.
pub fn build_blob_security_headers(
    requested_mime: Option<&str>,
    filename: Option<&str>,
    allow_inline: bool,
) -> (String, String) {
    let raw_mime = requested_mime
        .map(|s| s.split(';').next().unwrap_or("").trim().to_lowercase())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "application/octet-stream".to_string());

    let is_safe_raster = matches!(
        raw_mime.as_str(),
        "image/png" | "image/jpeg" | "image/jpg" | "image/gif" | "image/webp"
    );

    let sanitized: String = filename
        .unwrap_or("attachment")
        .chars()
        .map(|c| {
            if c.is_control() || matches!(c, '"' | '\\' | '/' | ';') {
                '_'
            } else {
                c
            }
        })
        .collect();
    let safe_name = if sanitized.trim().is_empty() {
        "attachment".to_string()
    } else {
        sanitized
    };

    if allow_inline && is_safe_raster {
        (raw_mime, format!("inline; filename=\"{safe_name}\""))
    } else {
        // Force attachment for everything else (including SVG, HTML, PDF)
        let content_type = if raw_mime == "text/html" || raw_mime == "image/svg+xml" {
            "application/octet-stream".to_string()
        } else {
            raw_mime
        };
        (
            content_type,
            format!("attachment; filename=\"{safe_name}\""),
        )
    }
}

pub fn compute_effective_max_upload_bytes(config_max_mb: u64, session: &JmapSession) -> u64 {
    let config_bytes = config_max_mb.saturating_mul(1024 * 1024);
    let session_max = session
        .capabilities
        .get(JMAP_CORE)
        .and_then(|c| c.get("maxSizeUpload"))
        .and_then(|v| v.as_u64());
    match session_max {
        Some(limit) if limit > 0 => config_bytes.min(limit),
        _ => config_bytes,
    }
}
