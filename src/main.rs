use std::time::Duration;

use tokio::net::TcpListener;
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

use lightmail_client::{
    build_router, config::Config, db, jmap::JmapClient, security::LoginRateLimiter, state::AppState,
};

#[tokio::main]
async fn main() {
    dotenvy::dotenv().ok();

    tracing_subscriber::registry()
        .with(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "lightmail_client=info,tower_http=info".into()),
        )
        .with(tracing_subscriber::fmt::layer())
        .init();

    let config = match Config::from_env() {
        Ok(cfg) => cfg,
        Err(err) => {
            eprintln!("Configuration error: {err}");
            std::process::exit(1);
        }
    };

    let pool = match db::init_pool(&config.database_url).await {
        Ok(pool) => pool,
        Err(err) => {
            eprintln!("Database initialization error: {err}");
            std::process::exit(1);
        }
    };

    let jmap = match JmapClient::new(&config.jmap_internal_url) {
        Ok(client) => client,
        Err(err) => {
            eprintln!("HTTP client initialization error: {err}");
            std::process::exit(1);
        }
    };

    // Hourly background cleanup of expired browser sessions (cascades to session_accounts)
    let cleanup_pool = pool.clone();
    tokio::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_secs(3600));
        loop {
            interval.tick().await;
            match db::prune_expired_sessions(&cleanup_pool).await {
                Ok(deleted) if deleted > 0 => {
                    tracing::info!(deleted, "Pruned expired browser sessions");
                }
                Err(err) => {
                    tracing::warn!(error = %err, "Failed to prune expired sessions");
                }
                _ => {}
            }
        }
    });

    let bind_addr = config.bind_addr.clone();
    let base_path = if config.app_base_path.is_empty() {
        "/".to_string()
    } else {
        config.app_base_path.clone()
    };

    let state = AppState {
        config,
        db: pool,
        jmap,
        rate_limiter: LoginRateLimiter::new(),
    };

    let app = build_router(state);

    let listener = match TcpListener::bind(&bind_addr).await {
        Ok(l) => l,
        Err(err) => {
            eprintln!("Failed to bind {bind_addr}: {err}");
            std::process::exit(1);
        }
    };

    tracing::info!(addr = %bind_addr, base_path = %base_path, "LightMailClient listening");

    if let Err(err) = axum::serve(listener, app).await {
        eprintln!("Server error: {err}");
        std::process::exit(1);
    }
}
