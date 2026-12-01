use axum::{
    body::Body,
    http::{Request, StatusCode, header},
};
use http_body_util::BodyExt;
use serde_json::Value;
use tower::ServiceExt;

use lightmail_client::{
    build_router,
    config::Config,
    crypto::{encrypt_secret, generate_session_token, hash_session_token},
    db::{create_browser_session, init_pool, list_session_accounts, upsert_session_account},
    jmap::JmapClient,
    routes::auth::SESSION_COOKIE_NAME,
    security::LoginRateLimiter,
    state::AppState,
};

async fn test_state(jmap_url: &str) -> (AppState, tempfile::TempDir) {
    let dir = tempfile::tempdir().unwrap();
    let db_path = dir.path().join("test.db");
    let db_url = format!("sqlite:{}?mode=rwc", db_path.display());
    let pool = init_pool(&db_url).await.unwrap();

    let config = Config {
        app_name: "TestMail".into(),
        app_base_path: "/mail".into(),
        app_logo: None,
        app_favicon: None,
        admin_panel_url: None,
        bind_addr: "127.0.0.1:0".into(),
        jmap_internal_url: jmap_url.into(),
        database_url: db_url,
        session_encryption_key: [11u8; 32],
        cookie_secure: false,
        session_ttl_days: 30,
        max_upload_mb: 25,
    };

    let jmap = JmapClient::new(&config.jmap_internal_url).unwrap();
    (
        AppState {
            config,
            db: pool,
            jmap,
            rate_limiter: LoginRateLimiter::new(),
        },
        dir,
    )
}

#[tokio::test]
async fn multi_account_slots_single_logout_and_logout_all_cascade() {
    let (state, _dir) = test_state("http://127.0.0.1:1").await;

    let raw_token = generate_session_token();
    let session_hash = hash_session_token(&raw_token);
    create_browser_session(&state.db, &session_hash, 30)
        .await
        .unwrap();

    let enc1 = encrypt_secret(&state.config.session_encryption_key, b"pw-one").unwrap();
    let enc2 = encrypt_secret(&state.config.session_encryption_key, b"pw-two").unwrap();

    let acc0 = upsert_session_account(
        &state.db,
        &session_hash,
        "alice@example.com",
        "Alice",
        "acc-alice",
        &enc1,
    )
    .await
    .unwrap();
    assert_eq!(acc0.slot_index, 0);

    let acc1 = upsert_session_account(
        &state.db,
        &session_hash,
        "bob@example.com",
        "Bob",
        "acc-bob",
        &enc2,
    )
    .await
    .unwrap();
    assert_eq!(acc1.slot_index, 1);

    // Re-upserting existing email keeps same slot_index
    let acc0_again = upsert_session_account(
        &state.db,
        &session_hash,
        "alice@example.com",
        "Alice Updated",
        "acc-alice",
        &enc1,
    )
    .await
    .unwrap();
    assert_eq!(acc0_again.slot_index, 0);

    let app = build_router(state.clone());
    let cookie_header = format!("{SESSION_COOKIE_NAME}={raw_token}");

    // GET /mail/api/accounts returns both accounts (no secrets)
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/mail/api/accounts")
                .header(header::COOKIE, &cookie_header)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let body = resp.into_body().collect().await.unwrap().to_bytes();
    let json: Value = serde_json::from_slice(&body).unwrap();
    assert_eq!(json["accounts"].as_array().unwrap().len(), 2);

    // DELETE /mail/api/accounts/0 removes only slot 0
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("DELETE")
                .uri("/mail/api/accounts/0")
                .header(header::COOKIE, &cookie_header)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let body = resp.into_body().collect().await.unwrap().to_bytes();
    let json: Value = serde_json::from_slice(&body).unwrap();
    assert_eq!(json["removed"], true);
    assert_eq!(json["remaining"], 1);

    // POST /mail/api/auth/logout-all cascades and deletes session + remaining slot 1
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/mail/api/auth/logout-all")
                .header(header::COOKIE, &cookie_header)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);

    let remaining = list_session_accounts(&state.db, &session_hash)
        .await
        .unwrap();
    assert!(remaining.is_empty());
}

#[tokio::test]
async fn health_is_200_and_mailboxes_returns_503_when_jmap_unreachable() {
    // Port 1 on loopback is closed/unreachable
    let (state, _dir) = test_state("http://127.0.0.1:1").await;

    let raw_token = generate_session_token();
    let session_hash = hash_session_token(&raw_token);
    create_browser_session(&state.db, &session_hash, 30)
        .await
        .unwrap();
    let enc = encrypt_secret(&state.config.session_encryption_key, b"pw-one").unwrap();
    upsert_session_account(
        &state.db,
        &session_hash,
        "alice@example.com",
        "Alice",
        "acc-alice",
        &enc,
    )
    .await
    .unwrap();

    let app = build_router(state.clone());

    // Health endpoint returns 200 OK
    let health_resp = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/mail/api/health")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(health_resp.status(), StatusCode::OK);

    // Mailboxes endpoint returns 503 mail_server_unavailable without logging user out
    let cookie_header = format!("{SESSION_COOKIE_NAME}={raw_token}");
    let mb_resp = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/mail/api/u/0/mailboxes")
                .header(header::COOKIE, &cookie_header)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(mb_resp.status(), StatusCode::SERVICE_UNAVAILABLE);
    let body = mb_resp.into_body().collect().await.unwrap().to_bytes();
    let json: Value = serde_json::from_slice(&body).unwrap();
    assert_eq!(json["code"], "mail_server_unavailable");

    // User is still logged in
    let remaining = list_session_accounts(&state.db, &session_hash)
        .await
        .unwrap();
    assert_eq!(remaining.len(), 1);
}

#[tokio::test]
async fn csrf_middleware_blocks_cross_origin_and_allows_same_origin() {
    let (state, _dir) = test_state("http://127.0.0.1:1").await;
    let app = build_router(state);

    // Cross-site POST rejected with 403
    let cross_site = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/mail/api/auth/logout-all")
                .header("sec-fetch-site", "cross-site")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(cross_site.status(), StatusCode::FORBIDDEN);

    // Mismatched Origin rejected with 403
    let bad_origin = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/mail/api/auth/logout-all")
                .header(header::ORIGIN, "https://attacker.example")
                .header(header::HOST, "mail.example.com")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(bad_origin.status(), StatusCode::FORBIDDEN);

    // Same-origin POST allowed
    let same_origin = app
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/mail/api/auth/logout-all")
                .header("sec-fetch-site", "same-origin")
                .header(header::ORIGIN, "https://mail.example.com")
                .header(header::HOST, "mail.example.com")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(same_origin.status(), StatusCode::OK);
}

#[tokio::test]
async fn login_rate_limiter_returns_429_after_threshold() {
    let (state, _dir) = test_state("http://127.0.0.1:1").await;
    let app = build_router(state);

    for i in 0..10 {
        let resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/mail/api/accounts/login")
                    .header(header::CONTENT_TYPE, "application/json")
                    .header("x-real-ip", "203.0.113.42")
                    .body(Body::from(
                        r#"{"email":"alice@example.com","password":"bad"}"#,
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_ne!(
            resp.status(),
            StatusCode::TOO_MANY_REQUESTS,
            "attempt {i} should not be rate limited yet"
        );
    }

    let blocked = app
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/mail/api/accounts/login")
                .header(header::CONTENT_TYPE, "application/json")
                .header("x-real-ip", "203.0.113.42")
                .body(Body::from(
                    r#"{"email":"alice@example.com","password":"bad"}"#,
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(blocked.status(), StatusCode::TOO_MANY_REQUESTS);
    assert!(blocked.headers().contains_key(header::RETRY_AFTER));
}

#[tokio::test]
async fn streaming_upload_without_content_length_rejects_oversize_stream_with_413() {
    use axum::{
        Json, Router,
        routing::{get, post},
    };
    use serde_json::json;

    // Spin up a minimal mock JMAP server advertising maxSizeUpload = 100 bytes
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let base_url = format!("http://{addr}");

    let mock_jmap = Router::new()
        .route(
            "/.well-known/jmap",
            get({
                let base_url = base_url.clone();
                move || {
                    let base_url = base_url.clone();
                    async move {
                        Json(json!({
                            "capabilities": {
                                "urn:ietf:params:jmap:core": { "maxSizeUpload": 100 }
                            },
                            "accounts": {
                                "acc-1": { "name": "Alice", "isPersonal": true }
                            },
                            "primaryAccounts": {
                                "urn:ietf:params:jmap:mail": "acc-1"
                            },
                            "username": "alice@example.com",
                            "apiUrl": format!("{base_url}/jmap/"),
                            "downloadUrl": format!("{base_url}/jmap/download/{{accountId}}/{{blobId}}"),
                            "uploadUrl": format!("{base_url}/jmap/upload/{{accountId}}"),
                            "eventSourceUrl": format!("{base_url}/jmap/events")
                        }))
                    }
                }
            }),
        )
        .route(
            "/jmap/upload/{accountId}",
            post(|| async { Json(json!({ "blobId": "b1", "type": "application/octet-stream", "size": 10 })) }),
        );

    tokio::spawn(async move {
        let _ = axum::serve(listener, mock_jmap).await;
    });

    let (state, _dir) = test_state(&base_url).await;
    let raw_token = generate_session_token();
    let session_hash = hash_session_token(&raw_token);
    create_browser_session(&state.db, &session_hash, 30)
        .await
        .unwrap();
    let enc = encrypt_secret(&state.config.session_encryption_key, b"pw").unwrap();
    upsert_session_account(
        &state.db,
        &session_hash,
        "alice@example.com",
        "Alice",
        "acc-1",
        &enc,
    )
    .await
    .unwrap();

    let app = build_router(state);
    let cookie_header = format!("{SESSION_COOKIE_NAME}={raw_token}");

    // Stream 256 bytes in chunks with NO Content-Length header
    let chunk_stream = futures_util::stream::iter(vec![
        Ok::<_, std::io::Error>(axum::body::Bytes::from(vec![b'a'; 64])),
        Ok(axum::body::Bytes::from(vec![b'b'; 64])),
        Ok(axum::body::Bytes::from(vec![b'c'; 64])),
        Ok(axum::body::Bytes::from(vec![b'd'; 64])),
    ]);

    let resp = app
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/mail/api/u/0/blobs?name=big.bin")
                .header(header::COOKIE, &cookie_header)
                .header(header::CONTENT_TYPE, "application/octet-stream")
                .body(Body::from_stream(chunk_stream))
                .unwrap(),
        )
        .await
        .unwrap();

    assert_eq!(resp.status(), StatusCode::PAYLOAD_TOO_LARGE);
}

#[tokio::test]
async fn spa_root_nested_routes_and_assets_return_200() {
    let (state, _dir) = test_state("http://127.0.0.1:1").await;
    let app = build_router(state);

    for path in ["/mail/", "/mail", "/mail/login", "/mail/u/0/"] {
        let resp = app
            .clone()
            .oneshot(Request::builder().uri(path).body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(
            resp.status(),
            StatusCode::OK,
            "path {path} should return 200"
        );
        let ct = resp
            .headers()
            .get(header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("");
        assert!(
            ct.contains("text/html"),
            "path {path} should return text/html, got {ct}"
        );
    }

    // Verify <base href="/mail/" /> is injected and referenced JS asset loads with 200 OK
    let root_resp = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/mail/")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    let html_bytes = root_resp.into_body().collect().await.unwrap().to_bytes();
    let html = String::from_utf8_lossy(&html_bytes);
    assert!(
        html.contains("<base href=\"/mail/\" />"),
        "index.html should contain runtime <base href=\"/mail/\" />"
    );

    if let Some(start) = html.find("./assets/") {
        let rest = &html[start + 2..];
        let end = rest.find('"').unwrap();
        let asset_rel = &rest[..end];
        let asset_url = format!("/mail/{asset_rel}");
        let asset_resp = app
            .oneshot(
                Request::builder()
                    .uri(&asset_url)
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(asset_resp.status(), StatusCode::OK);
        let ct = asset_resp
            .headers()
            .get(header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("");
        assert!(
            ct.contains("javascript") || ct.contains("css"),
            "asset {asset_url} should return JS/CSS Content-Type, got {ct}"
        );
    }
}

#[tokio::test]
async fn local_branding_assets_and_html_title_favicon_injection_work() {
    use lightmail_client::config::BrandingSource;

    let (mut state, dir) = test_state("http://127.0.0.1:1").await;
    let logo_path = dir.path().join("logo.png");
    let fav_path = dir.path().join("favicon.ico");
    std::fs::write(&logo_path, b"PNG_BYTES").unwrap();
    std::fs::write(&fav_path, b"ICO_BYTES").unwrap();

    state.config.app_name = "Acme <Mail>".into();
    state.config.app_logo = Some(BrandingSource::LocalFile(logo_path));
    state.config.app_favicon = Some(BrandingSource::LocalFile(fav_path));

    let app = build_router(state);

    let cfg_resp = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/mail/api/config")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(cfg_resp.status(), StatusCode::OK);
    let cfg_json: Value =
        serde_json::from_slice(&cfg_resp.into_body().collect().await.unwrap().to_bytes()).unwrap();
    assert_eq!(cfg_json["logo_url"], "/mail/branding/logo");
    assert_eq!(cfg_json["favicon_url"], "/mail/branding/favicon");

    let logo_resp = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/mail/branding/logo")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(logo_resp.status(), StatusCode::OK);
    assert_eq!(
        logo_resp.headers().get(header::CONTENT_TYPE).unwrap(),
        "image/png"
    );

    let fav_resp = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/mail/branding/favicon")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(fav_resp.status(), StatusCode::OK);
    assert_eq!(
        fav_resp.headers().get(header::CONTENT_TYPE).unwrap(),
        "image/x-icon"
    );

    let index_resp = app
        .oneshot(
            Request::builder()
                .uri("/mail/")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    let html = String::from_utf8_lossy(&index_resp.into_body().collect().await.unwrap().to_bytes())
        .to_string();
    assert!(html.contains("<title>Acme &lt;Mail&gt;</title>"));
    assert!(html.contains("<link rel=\"icon\" href=\"/mail/branding/favicon\" />"));
    assert!(!html.contains("./favicon.svg"));
}

#[tokio::test]
async fn default_favicon_svg_is_served_and_linked_when_unset() {
    let (state, _dir) = test_state("http://127.0.0.1:1").await;
    let app = build_router(state);

    let index_resp = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/mail/")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(index_resp.status(), StatusCode::OK);
    let html = String::from_utf8_lossy(&index_resp.into_body().collect().await.unwrap().to_bytes())
        .to_string();
    assert!(html.contains("<link rel=\"icon\" type=\"image/svg+xml\" href=\"./favicon.svg\" />"));

    let svg_resp = app
        .oneshot(
            Request::builder()
                .uri("/mail/favicon.svg")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(svg_resp.status(), StatusCode::OK);
    let ct = svg_resp
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    assert!(
        ct.contains("image/svg+xml"),
        "expected image/svg+xml, got {ct}"
    );
}

#[tokio::test]
async fn svg_branding_asset_sets_sandbox_csp_and_nosniff() {
    use lightmail_client::config::BrandingSource;

    let (mut state, dir) = test_state("http://127.0.0.1:1").await;
    let svg_path = dir.path().join("logo.svg");
    std::fs::write(&svg_path, b"<svg><script>alert(1)</script></svg>").unwrap();
    state.config.app_logo = Some(BrandingSource::LocalFile(svg_path));

    let app = build_router(state);
    let resp = app
        .oneshot(
            Request::builder()
                .uri("/mail/branding/logo")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();

    assert_eq!(resp.status(), StatusCode::OK);
    assert_eq!(
        resp.headers().get(header::CONTENT_TYPE).unwrap(),
        "image/svg+xml"
    );
    assert_eq!(
        resp.headers().get(header::CONTENT_SECURITY_POLICY).unwrap(),
        "default-src 'none'; sandbox"
    );
    assert_eq!(
        resp.headers().get(header::X_CONTENT_TYPE_OPTIONS).unwrap(),
        "nosniff"
    );
}
