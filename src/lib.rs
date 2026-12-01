pub mod config;
pub mod crypto;
pub mod db;
pub mod error;
pub mod jmap;
pub mod routes;
pub mod security;
pub mod spa;
pub mod state;

use axum::{
    Router,
    body::Body,
    extract::DefaultBodyLimit,
    http::Request,
    middleware,
    routing::{delete, get, patch, post},
};
use tower_http::trace::TraceLayer;

use crate::{spa::SpaBranding, state::AppState};

pub fn build_router(state: AppState) -> Router {
    let base_path = state.config.app_base_path.clone();

    let api = Router::new()
        .route("/health", get(routes::health::health))
        .route("/config", get(routes::health::public_config))
        .route("/accounts", get(routes::auth::list_accounts))
        .route("/accounts/unread", get(routes::auth::accounts_unread))
        .route("/accounts/login", post(routes::auth::login))
        .route("/accounts/{slot}", delete(routes::auth::logout_slot))
        .route("/auth/logout-all", post(routes::auth::logout_all))
        .route(
            "/u/{slot}/mailboxes",
            get(routes::mailboxes::get_mailboxes).post(routes::mailboxes::create_mailbox),
        )
        .route(
            "/u/{slot}/mailboxes/reorder",
            post(routes::mailboxes::reorder_mailboxes),
        )
        .route(
            "/u/{slot}/mailboxes/{mailboxId}",
            patch(routes::mailboxes::rename_mailbox).delete(routes::mailboxes::delete_mailbox),
        )
        .route("/u/{slot}/threads", get(routes::threads::list_threads))
        .route(
            "/u/{slot}/threads/{threadId}",
            get(routes::threads::get_thread_detail),
        )
        .route("/u/{slot}/actions", post(routes::actions::post_actions))
        .route(
            "/u/{slot}/identities",
            get(routes::compose::get_identities).post(routes::compose::create_identity),
        )
        .route(
            "/u/{slot}/identities/{identityId}",
            patch(routes::compose::update_identity),
        )
        .route("/u/{slot}/drafts", post(routes::compose::save_draft))
        .route(
            "/u/{slot}/drafts/{emailId}",
            delete(routes::compose::delete_draft),
        )
        .route(
            "/u/{slot}/messages/send",
            post(routes::compose::send_message),
        )
        .route(
            "/u/{slot}/messages/{emailId}/raw",
            get(routes::threads::get_raw_message),
        )
        .route(
            "/u/{slot}/blobs",
            post(routes::blobs::upload_blob).layer(DefaultBodyLimit::disable()),
        )
        .route("/u/{slot}/blobs/{blobId}", get(routes::blobs::get_blob))
        .route("/u/{slot}/events", get(routes::events::stream_events))
        .layer(middleware::from_fn(security::csrf_middleware));

    let branding = SpaBranding {
        base_path: base_path.clone(),
        app_name: state.config.app_name.clone(),
        favicon_url: state.config.resolve_favicon_url(),
    };
    let branding_root = branding.clone();
    let branding_fallback = branding.clone();

    let app_subrouter = Router::new()
        .nest("/api", api)
        .route("/branding/logo", get(routes::health::serve_branding_logo))
        .route(
            "/branding/favicon",
            get(routes::health::serve_branding_favicon),
        )
        .route(
            "/",
            get(move |req: Request<Body>| spa::serve_spa(branding_root.clone(), req)),
        )
        .fallback(move |req: Request<Body>| spa::serve_spa(branding_fallback.clone(), req));

    let root = if base_path.is_empty() {
        app_subrouter
    } else {
        let branding_slash = branding.clone();
        Router::new()
            .route(
                &format!("{base_path}/"),
                get(move |req: Request<Body>| spa::serve_spa(branding_slash.clone(), req)),
            )
            .nest(&base_path, app_subrouter)
    };

    root.with_state(state)
        .layer(middleware::from_fn(security::security_headers_middleware))
        .layer(TraceLayer::new_for_http())
}
