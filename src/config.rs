use base64::Engine;
use std::env;
use std::path::PathBuf;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum ConfigError {
    #[error("Missing required environment variable: {0}")]
    MissingVar(&'static str),
    #[error("Invalid {0}: {1}")]
    InvalidVar(&'static str, String),
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum BrandingSource {
    ExternalUrl(String),
    LocalFile(PathBuf),
}

impl BrandingSource {
    pub fn parse(raw: &str) -> Self {
        let trimmed = raw.trim();
        if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
            Self::ExternalUrl(trimmed.to_string())
        } else {
            Self::LocalFile(PathBuf::from(trimmed))
        }
    }
}

#[derive(Clone, Debug)]
pub struct Config {
    pub app_name: String,
    /// Normalized base path: "" (root) or "/mail" (leading slash, no trailing slash).
    pub app_base_path: String,
    pub app_logo: Option<BrandingSource>,
    pub app_favicon: Option<BrandingSource>,
    pub admin_panel_url: Option<String>,
    pub bind_addr: String,
    /// Internal JMAP base URL without trailing slash (e.g. "http://127.0.0.1:8080").
    pub jmap_internal_url: String,
    pub database_url: String,
    pub session_encryption_key: [u8; 32],
    pub cookie_secure: bool,
    pub session_ttl_days: i64,
    pub max_upload_mb: u64,
}

impl Config {
    pub fn resolve_logo_url(&self) -> Option<String> {
        match &self.app_logo {
            Some(BrandingSource::ExternalUrl(u)) => Some(u.clone()),
            Some(BrandingSource::LocalFile(_)) => {
                Some(format!("{}/branding/logo", self.app_base_path))
            }
            None => None,
        }
    }

    pub fn resolve_favicon_url(&self) -> Option<String> {
        match &self.app_favicon {
            Some(BrandingSource::ExternalUrl(u)) => Some(u.clone()),
            Some(BrandingSource::LocalFile(_)) => {
                Some(format!("{}/branding/favicon", self.app_base_path))
            }
            None => None,
        }
    }

    pub fn from_env() -> Result<Self, ConfigError> {
        let app_name = env_or("APP_NAME", "LightMail");
        let raw_base_path = env_or("APP_BASE_PATH", "/mail");
        let app_base_path = normalize_base_path(&raw_base_path);

        let app_logo = non_empty_env("APP_LOGO")
            .or_else(|| non_empty_env("APP_LOGO_URL"))
            .map(|v| BrandingSource::parse(&v));
        let app_favicon = non_empty_env("APP_FAVICON")
            .or_else(|| non_empty_env("APP_FAVICON_URL"))
            .map(|v| BrandingSource::parse(&v));
        let admin_panel_url = non_empty_env("ADMIN_PANEL_URL");
        let bind_addr = env_or("BIND_ADDR", "127.0.0.1:3000");

        let raw_jmap = env_or("JMAP_INTERNAL_URL", "http://127.0.0.1:8080");
        let jmap_internal_url = raw_jmap.trim_end_matches('/').to_string();
        if url::Url::parse(&jmap_internal_url).is_err() {
            return Err(ConfigError::InvalidVar(
                "JMAP_INTERNAL_URL",
                "must be a valid URL".to_string(),
            ));
        }

        let database_url = env_or("DATABASE_URL", "sqlite:./data/lightmail.db?mode=rwc");

        let raw_key = env::var("SESSION_ENCRYPTION_KEY")
            .map_err(|_| ConfigError::MissingVar("SESSION_ENCRYPTION_KEY"))?;
        let trimmed_key = raw_key.trim();
        if trimmed_key.is_empty() {
            return Err(ConfigError::MissingVar("SESSION_ENCRYPTION_KEY"));
        }
        let session_encryption_key = parse_encryption_key(trimmed_key)?;

        let cookie_secure = match env_or("COOKIE_SECURE", "true").to_lowercase().as_str() {
            "true" | "1" | "yes" => true,
            "false" | "0" | "no" => false,
            other => {
                return Err(ConfigError::InvalidVar(
                    "COOKIE_SECURE",
                    format!("expected true/false, got '{other}'"),
                ));
            }
        };

        let session_ttl_days: i64 = env_or("SESSION_TTL_DAYS", "30").parse().map_err(|_| {
            ConfigError::InvalidVar("SESSION_TTL_DAYS", "must be a positive integer".into())
        })?;
        if session_ttl_days <= 0 {
            return Err(ConfigError::InvalidVar(
                "SESSION_TTL_DAYS",
                "must be > 0".into(),
            ));
        }

        let max_upload_mb: u64 = env_or("MAX_UPLOAD_MB", "25").parse().map_err(|_| {
            ConfigError::InvalidVar("MAX_UPLOAD_MB", "must be a positive integer".into())
        })?;
        if max_upload_mb == 0 {
            return Err(ConfigError::InvalidVar(
                "MAX_UPLOAD_MB",
                "must be > 0".into(),
            ));
        }

        Ok(Self {
            app_name,
            app_base_path,
            app_logo,
            app_favicon,
            admin_panel_url,
            bind_addr,
            jmap_internal_url,
            database_url,
            session_encryption_key,
            cookie_secure,
            session_ttl_days,
            max_upload_mb,
        })
    }
}

fn env_or(key: &str, default: &str) -> String {
    match env::var(key) {
        Ok(v) if !v.trim().is_empty() => v.trim().to_string(),
        _ => default.to_string(),
    }
}

fn non_empty_env(key: &str) -> Option<String> {
    env::var(key)
        .ok()
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
}

pub fn normalize_base_path(raw: &str) -> String {
    let trimmed = raw.trim().trim_matches('/');
    if trimmed.is_empty() {
        String::new()
    } else {
        format!("/{trimmed}")
    }
}

pub fn parse_encryption_key(raw: &str) -> Result<[u8; 32], ConfigError> {
    if raw.len() == 64 {
        let bytes = hex::decode(raw).map_err(|_| {
            ConfigError::InvalidVar(
                "SESSION_ENCRYPTION_KEY",
                "64-char key must be valid hex".to_string(),
            )
        })?;
        let arr: [u8; 32] = bytes.try_into().map_err(|_| {
            ConfigError::InvalidVar(
                "SESSION_ENCRYPTION_KEY",
                "decoded hex must be exactly 32 bytes".to_string(),
            )
        })?;
        return Ok(arr);
    }

    if let Ok(bytes) = base64::engine::general_purpose::STANDARD.decode(raw) {
        if bytes.len() == 32 {
            let arr: [u8; 32] = bytes.try_into().expect("length checked");
            return Ok(arr);
        }
    }

    Err(ConfigError::InvalidVar(
        "SESSION_ENCRYPTION_KEY",
        "must be a 32-byte key encoded as 64 hex characters or 44-char base64".to_string(),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_base_paths() {
        assert_eq!(normalize_base_path(""), "");
        assert_eq!(normalize_base_path("/"), "");
        assert_eq!(normalize_base_path("/mail"), "/mail");
        assert_eq!(normalize_base_path("/mail/"), "/mail");
        assert_eq!(normalize_base_path("mail"), "/mail");
    }

    #[test]
    fn parses_hex_and_base64_keys() {
        let hex_key = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
        assert!(parse_encryption_key(hex_key).is_ok());

        let b64_key = base64::engine::general_purpose::STANDARD.encode([7u8; 32]);
        assert_eq!(parse_encryption_key(&b64_key).unwrap(), [7u8; 32]);

        assert!(parse_encryption_key("too-short").is_err());
    }
}
