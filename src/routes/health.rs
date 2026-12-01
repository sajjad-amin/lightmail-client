use std::path::Path;

use axum::{
    Json,
    body::Body,
    extract::State,
    http::{StatusCode, header},
    response::{IntoResponse, Response},
};
use serde::Serialize;

use crate::{config::BrandingSource, state::AppState};

#[derive(Serialize)]
pub struct HealthResponse {
    pub status: &'static str,
    pub version: &'static str,
}

#[derive(Serialize)]
pub struct PublicConfigResponse {
    pub app_name: String,
    pub base_path: String,
    pub logo_url: Option<String>,
    pub favicon_url: Option<String>,
    pub admin_panel_url: Option<String>,
    pub max_upload_mb: u64,
}

/// Always returns 200 OK; never blocks on or calls the upstream JMAP server.
pub async fn health() -> Json<HealthResponse> {
    Json(HealthResponse {
        status: "ok",
        version: env!("CARGO_PKG_VERSION"),
    })
}

pub async fn public_config(State(state): State<AppState>) -> Json<PublicConfigResponse> {
    Json(PublicConfigResponse {
        app_name: state.config.app_name.clone(),
        base_path: state.config.app_base_path.clone(),
        logo_url: state.config.resolve_logo_url(),
        favicon_url: state.config.resolve_favicon_url(),
        admin_panel_url: state.config.admin_panel_url.clone(),
        max_upload_mb: state.config.max_upload_mb,
    })
}

pub async fn serve_branding_logo(State(state): State<AppState>) -> Response {
    serve_local_branding_asset(state.config.app_logo.as_ref()).await
}

pub async fn serve_branding_favicon(State(state): State<AppState>) -> Response {
    serve_local_branding_asset(state.config.app_favicon.as_ref()).await
}

async fn serve_local_branding_asset(source: Option<&BrandingSource>) -> Response {
    let Some(BrandingSource::LocalFile(path)) = source else {
        return StatusCode::NOT_FOUND.into_response();
    };

    let Some(content_type) = allowed_branding_mime(path) else {
        tracing::warn!(path = %path.display(), "Unsupported branding asset extension");
        return StatusCode::NOT_FOUND.into_response();
    };

    match tokio::fs::read(path).await {
        Ok(bytes) => {
            let mut builder = Response::builder()
                .status(StatusCode::OK)
                .header(header::CONTENT_TYPE, content_type)
                .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
                .header(header::CACHE_CONTROL, "public, max-age=3600");
            if content_type == "image/svg+xml" {
                builder = builder.header(
                    header::CONTENT_SECURITY_POLICY,
                    "default-src 'none'; sandbox",
                );
            }
            builder
                .body(Body::from(bytes))
                .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
        }
        Err(err) => {
            tracing::warn!(path = %path.display(), error = %err, "Branding asset file not readable");
            StatusCode::NOT_FOUND.into_response()
        }
    }
}

fn allowed_branding_mime(path: &Path) -> Option<&'static str> {
    let ext = path.extension()?.to_str()?.to_ascii_lowercase();
    match ext.as_str() {
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "webp" => Some("image/webp"),
        "svg" => Some("image/svg+xml"),
        "ico" => Some("image/x-icon"),
        _ => None,
    }
}
