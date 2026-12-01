use axum::{
    body::Body,
    http::{Request, Response, StatusCode, header},
    response::IntoResponse,
};
use rust_embed::Embed;

#[derive(Embed)]
#[folder = "frontend/dist"]
struct FrontendAssets;

#[derive(Clone, Debug)]
pub struct SpaBranding {
    pub base_path: String,
    pub app_name: String,
    pub favicon_url: Option<String>,
}

fn escape_html_attr(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}

pub fn render_spa_index(raw_html: &str, branding: &SpaBranding) -> String {
    let base_href = if branding.base_path.is_empty() {
        "/".to_string()
    } else {
        format!("{}/", branding.base_path)
    };
    let safe_title = escape_html_attr(&branding.app_name);

    let mut out =
        if let (Some(start), Some(end)) = (raw_html.find("<title>"), raw_html.find("</title>")) {
            if start < end {
                format!(
                    "{}<title>{}</title>{}",
                    &raw_html[..start],
                    safe_title,
                    &raw_html[end + "</title>".len()..]
                )
            } else {
                raw_html.to_string()
            }
        } else {
            raw_html.to_string()
        };

    let head_inject = format!("<head>\n    <base href=\"{base_href}\" />");
    if out.contains("<head>") {
        out = out.replacen("<head>", &head_inject, 1);
    }

    if let Some(fav) = branding.favicon_url.as_deref().filter(|s| !s.is_empty()) {
        let custom_link = format!("<link rel=\"icon\" href=\"{}\" />", escape_html_attr(fav));
        let default_link = "<link rel=\"icon\" type=\"image/svg+xml\" href=\"./favicon.svg\" />";
        if out.contains(default_link) {
            out = out.replacen(default_link, &custom_link, 1);
        } else if out.contains("<head>") {
            out = out.replacen(
                &head_inject,
                &format!("{head_inject}\n    {custom_link}"),
                1,
            );
        }
    }

    out
}

pub async fn serve_spa(branding: SpaBranding, req: Request<Body>) -> impl IntoResponse {
    let raw_path = req.uri().path();
    let stripped = if !branding.base_path.is_empty() && raw_path.starts_with(&branding.base_path) {
        &raw_path[branding.base_path.len()..]
    } else {
        raw_path
    };
    let rel_path = stripped.trim_start_matches('/');

    // Try exact static asset first (if non-empty)
    if !rel_path.is_empty() {
        if let Some(asset) = FrontendAssets::get(rel_path) {
            let mime = mime_guess::from_path(rel_path).first_or_octet_stream();
            return Response::builder()
                .status(StatusCode::OK)
                .header(header::CONTENT_TYPE, mime.as_ref())
                .body(Body::from(asset.data.into_owned()))
                .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response());
        }
    }

    // SPA fallback to index.html with runtime <base href>, <title>, and <link rel="icon">
    match FrontendAssets::get("index.html") {
        Some(index) => {
            let html = String::from_utf8_lossy(&index.data);
            let injected = render_spa_index(&html, &branding);

            Response::builder()
                .status(StatusCode::OK)
                .header(header::CONTENT_TYPE, "text/html; charset=utf-8")
                .body(Body::from(injected))
                .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
        }
        None => (
            StatusCode::NOT_FOUND,
            "Frontend assets not built. Run `npm --prefix frontend run build`.",
        )
            .into_response(),
    }
}
