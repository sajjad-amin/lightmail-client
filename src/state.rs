use sqlx::SqlitePool;

use crate::config::Config;
use crate::jmap::JmapClient;
use crate::security::LoginRateLimiter;

#[derive(Clone)]
pub struct AppState {
    pub config: Config,
    pub db: SqlitePool,
    pub jmap: JmapClient,
    pub rate_limiter: LoginRateLimiter,
}
