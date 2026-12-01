use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

use axum::{
    Json,
    body::Body,
    http::{HeaderMap, HeaderValue, Method, Request, StatusCode, header},
    middleware::Next,
    response::{IntoResponse, Response},
};
use serde::Serialize;
use url::Url;

const MAX_LOGIN_ATTEMPTS: usize = 10;
const LOGIN_WINDOW: Duration = Duration::from_secs(15 * 60);
const MAX_TRACKED_IPS: usize = 4096;

#[derive(Clone, Default)]
pub struct LoginRateLimiter {
    attempts: Arc<Mutex<HashMap<String, Vec<Instant>>>>,
}

impl LoginRateLimiter {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn check_and_record(&self, client_ip: &str) -> Result<(), u64> {
        self.check_and_record_at(client_ip, Instant::now())
    }

    pub fn check_and_record_at(&self, client_ip: &str, now: Instant) -> Result<(), u64> {
        let mut map = self.attempts.lock().expect("rate limiter mutex poisoned");
        let cutoff = now.checked_sub(LOGIN_WINDOW).unwrap_or(now);

        if map.len() > 512 {
            map.retain(|_, times| {
                times.retain(|&t| t > cutoff);
                !times.is_empty()
            });
        }

        if map.len() >= MAX_TRACKED_IPS && !map.contains_key(client_ip) {
            if let Some(oldest_ip) = map
                .iter()
                .min_by_key(|(_, times)| times.last().copied().unwrap_or(cutoff))
                .map(|(ip, _)| ip.clone())
            {
                map.remove(&oldest_ip);
            }
        }

        let entry = map.entry(client_ip.to_string()).or_default();
        entry.retain(|&t| t > cutoff);

        if entry.len() >= MAX_LOGIN_ATTEMPTS {
            let oldest = entry[0];
            let retry_after = LOGIN_WINDOW
                .saturating_sub(now.saturating_duration_since(oldest))
                .as_secs()
                .max(1);
            return Err(retry_after);
        }

        entry.push(now);
        Ok(())
    }
}

pub fn extract_client_ip(headers: &HeaderMap) -> String {
    if let Some(real_ip) = headers
        .get("x-real-ip")
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        return real_ip.to_string();
    }

    if let Some(xff) = headers.get("x-forwarded-for").and_then(|v| v.to_str().ok()) {
        if let Some(rightmost) = xff.rsplit(',').map(str::trim).find(|s| !s.is_empty()) {
            return rightmost.to_string();
        }
    }

    "unknown".to_string()
}

#[derive(Serialize)]
struct CsrfErrorBody {
    code: &'static str,
    message: &'static str,
}

fn csrf_forbidden() -> Response {
    (
        StatusCode::FORBIDDEN,
        Json(CsrfErrorBody {
            code: "csrf_rejected",
            message: "Cross-site state-changing request rejected.",
        }),
    )
        .into_response()
}

pub fn is_csrf_allowed(method: &Method, headers: &HeaderMap) -> bool {
    if !matches!(
        *method,
        Method::POST | Method::PUT | Method::PATCH | Method::DELETE
    ) {
        return true;
    }

    if let Some(sec_fetch_site) = headers
        .get("sec-fetch-site")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.trim().to_ascii_lowercase())
    {
        if sec_fetch_site == "cross-site" {
            return false;
        }
    }

    if let Some(origin_raw) = headers
        .get(header::ORIGIN)
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
    {
        let Ok(origin_url) = Url::parse(origin_raw) else {
            return false;
        };
        let Some(origin_host) = origin_url.host_str() else {
            return false;
        };

        let expected_host_header = headers
            .get("x-forwarded-host")
            .and_then(|v| v.to_str().ok())
            .and_then(|s| s.split(',').next())
            .or_else(|| headers.get(header::HOST).and_then(|v| v.to_str().ok()))
            .map(str::trim)
            .filter(|s| !s.is_empty());

        let Some(host_val) = expected_host_header else {
            return false;
        };

        let origin_authority = match origin_url.port() {
            Some(p) => format!("{origin_host}:{p}").to_ascii_lowercase(),
            None => origin_host.to_ascii_lowercase(),
        };

        let host_lower = host_val.to_ascii_lowercase();
        if origin_authority != host_lower {
            // Also allow when Origin omits default port (e.g. https://mail.example.com vs mail.example.com)
            // or when Host omits port and Origin uses standard port.
            let host_only = host_lower.split(':').next().unwrap_or("");
            if origin_url.port().is_none() && origin_host.eq_ignore_ascii_case(host_only) {
                return true;
            }
            return false;
        }
    }

    true
}

pub async fn csrf_middleware(req: Request<Body>, next: Next) -> Response {
    if !is_csrf_allowed(req.method(), req.headers()) {
        return csrf_forbidden();
    }
    next.run(req).await
}

pub async fn security_headers_middleware(req: Request<Body>, next: Next) -> Response {
    let mut resp = next.run(req).await;
    let headers = resp.headers_mut();

    headers
        .entry(header::X_FRAME_OPTIONS)
        .or_insert_with(|| HeaderValue::from_static("DENY"));
    headers
        .entry(header::X_CONTENT_TYPE_OPTIONS)
        .or_insert_with(|| HeaderValue::from_static("nosniff"));
    headers
        .entry(header::REFERRER_POLICY)
        .or_insert_with(|| HeaderValue::from_static("no-referrer"));
    headers.entry(header::CONTENT_SECURITY_POLICY).or_insert_with(|| {
        HeaderValue::from_static(
            "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; frame-src 'self' blob:; connect-src 'self'; font-src 'self' data:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
        )
    });

    resp
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rate_limiter_blocks_after_10_attempts_within_window() {
        let limiter = LoginRateLimiter::new();
        let start = Instant::now();
        for _ in 0..10 {
            assert!(limiter.check_and_record_at("192.0.2.10", start).is_ok());
        }
        let blocked = limiter.check_and_record_at("192.0.2.10", start);
        assert!(blocked.is_err());
        assert!(blocked.unwrap_err() >= 1);

        // Different IP is unaffected
        assert!(limiter.check_and_record_at("192.0.2.11", start).is_ok());

        // After window expires, IP is allowed again
        let after = start + LOGIN_WINDOW + Duration::from_secs(1);
        assert!(limiter.check_and_record_at("192.0.2.10", after).is_ok());
    }

    #[test]
    fn csrf_rejects_cross_site_and_mismatched_origin() {
        let mut cross_site = HeaderMap::new();
        cross_site.insert("sec-fetch-site", HeaderValue::from_static("cross-site"));
        assert!(!is_csrf_allowed(&Method::POST, &cross_site));

        let mut bad_origin = HeaderMap::new();
        bad_origin.insert(
            header::ORIGIN,
            HeaderValue::from_static("https://evil.example"),
        );
        bad_origin.insert(header::HOST, HeaderValue::from_static("mail.example.com"));
        assert!(!is_csrf_allowed(&Method::POST, &bad_origin));

        let mut same_origin = HeaderMap::new();
        same_origin.insert("sec-fetch-site", HeaderValue::from_static("same-origin"));
        same_origin.insert(
            header::ORIGIN,
            HeaderValue::from_static("https://mail.example.com"),
        );
        same_origin.insert(header::HOST, HeaderValue::from_static("mail.example.com"));
        assert!(is_csrf_allowed(&Method::POST, &same_origin));

        // GET is always allowed
        assert!(is_csrf_allowed(&Method::GET, &cross_site));
    }

    #[test]
    fn rate_limiter_caps_tracked_ips_and_uses_rightmost_xff() {
        let limiter = LoginRateLimiter::new();
        let start = Instant::now();
        for i in 0..(MAX_TRACKED_IPS + 50) {
            let ip = format!("198.51.100.{}", i);
            assert!(limiter.check_and_record_at(&ip, start).is_ok());
        }
        let map = limiter.attempts.lock().unwrap();
        assert!(map.len() <= MAX_TRACKED_IPS);

        let mut headers = HeaderMap::new();
        headers.insert(
            "x-forwarded-for",
            HeaderValue::from_static("1.2.3.4, 198.51.100.99"),
        );
        assert_eq!(extract_client_ip(&headers), "198.51.100.99");

        headers.insert("x-real-ip", HeaderValue::from_static("203.0.113.7"));
        assert_eq!(extract_client_ip(&headers), "203.0.113.7");
    }
}
