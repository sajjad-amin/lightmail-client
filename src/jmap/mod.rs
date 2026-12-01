use std::time::Duration;

use serde_json::{Value, json};
use url::Url;

use crate::error::AppError;

mod actions;
mod blobs;
mod compose;
mod mailboxes;
#[cfg(test)]
mod tests;
mod threads;
mod types;

pub use actions::*;
pub use blobs::*;
pub use compose::*;
pub use mailboxes::*;
pub use threads::*;
pub use types::*;

pub const JMAP_CORE: &str = "urn:ietf:params:jmap:core";
pub const JMAP_MAIL: &str = "urn:ietf:params:jmap:mail";
pub const JMAP_QUOTA: &str = "urn:ietf:params:jmap:quota";
pub const JMAP_SUBMISSION: &str = "urn:ietf:params:jmap:submission";

#[derive(Clone)]
pub struct JmapClient {
    http: reqwest::Client,
    stream_http: reqwest::Client,
    internal_base: String,
}

impl JmapClient {
    /// Creates a new JMAP client. Does NOT perform any network calls on startup.
    pub fn new(internal_base: impl Into<String>) -> Result<Self, reqwest::Error> {
        let http = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(5))
            .timeout(Duration::from_secs(20))
            .build()?;

        // Streaming / SSE client has no overall request timeout
        let stream_http = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(5))
            .build()?;

        Ok(Self {
            http,
            stream_http,
            internal_base: internal_base.into().trim_end_matches('/').to_string(),
        })
    }

    pub async fn fetch_session(
        &self,
        email: &str,
        password: &str,
    ) -> Result<JmapSession, AppError> {
        let discovery_url = format!("{}/.well-known/jmap", self.internal_base);
        let resp = self
            .http
            .get(&discovery_url)
            .basic_auth(email, Some(password))
            .send()
            .await
            .map_err(|e| AppError::MailServerUnavailable(e.to_string()))?;

        let status = resp.status();
        if status == reqwest::StatusCode::UNAUTHORIZED || status == reqwest::StatusCode::FORBIDDEN {
            return Err(AppError::InvalidCredentials);
        }
        if status.is_server_error() {
            return Err(AppError::MailServerUnavailable(format!(
                "upstream returned HTTP {status}"
            )));
        }
        if !status.is_success() {
            return Err(AppError::MailServerUnavailable(format!(
                "unexpected HTTP {status} from JMAP session"
            )));
        }

        let session: JmapSession = resp
            .json()
            .await
            .map_err(|e| AppError::MailServerUnavailable(format!("invalid session JSON: {e}")))?;

        if session.username.is_empty() || !session.primary_accounts.contains_key(JMAP_MAIL) {
            return Err(AppError::InvalidCredentials);
        }

        Ok(session)
    }

    pub async fn verify_credentials(
        &self,
        email: &str,
        password: &str,
    ) -> Result<VerifiedAccount, AppError> {
        let session = self.fetch_session(email, password).await?;
        let account_id = session
            .primary_accounts
            .get(JMAP_MAIL)
            .cloned()
            .ok_or(AppError::InvalidCredentials)?;

        let display_name = session
            .accounts
            .get(&account_id)
            .map(|a| a.name.trim().to_string())
            .filter(|n| !n.is_empty())
            .unwrap_or_else(|| email.to_string());

        Ok(VerifiedAccount {
            jmap_account_id: account_id,
            display_name,
        })
    }

    pub async fn call_jmap(
        &self,
        api_url: &str,
        email: &str,
        password: &str,
        using: Vec<&str>,
        method_calls: Vec<Value>,
    ) -> Result<Value, AppError> {
        let internal_api_url = rewrite_url_origin(api_url, &self.internal_base)?;
        let payload = json!({
            "using": using,
            "methodCalls": method_calls,
        });

        let resp = self
            .http
            .post(&internal_api_url)
            .basic_auth(email, Some(password))
            .json(&payload)
            .send()
            .await
            .map_err(|e| AppError::MailServerUnavailable(e.to_string()))?;

        let status = resp.status();
        if status == reqwest::StatusCode::UNAUTHORIZED || status == reqwest::StatusCode::FORBIDDEN {
            return Err(AppError::InvalidCredentials);
        }
        if status.is_server_error() {
            return Err(AppError::MailServerUnavailable(format!(
                "upstream JMAP returned HTTP {status}"
            )));
        }
        if !status.is_success() {
            return Err(AppError::MailServerUnavailable(format!(
                "unexpected HTTP {status} from JMAP apiUrl"
            )));
        }

        resp.json::<Value>()
            .await
            .map_err(|e| AppError::MailServerUnavailable(format!("invalid JMAP JSON: {e}")))
    }
}

pub(super) fn url_encode_component(s: &str) -> String {
    url::form_urlencoded::byte_serialize(s.as_bytes()).collect()
}

pub(super) fn extract_method_responses(response: &Value) -> Result<&Vec<Value>, AppError> {
    response
        .get("methodResponses")
        .and_then(|v| v.as_array())
        .ok_or_else(|| {
            AppError::MailServerUnavailable("missing methodResponses in JMAP response".into())
        })
}

pub(super) fn iter_method_responses(
    responses: &[Value],
) -> impl Iterator<Item = (&str, &Value, &str)> {
    responses.iter().filter_map(|entry| {
        let arr = entry.as_array()?;
        if arr.len() < 3 {
            return None;
        }
        let method = arr[0].as_str()?;
        let obj = &arr[1];
        let call_id = arr[2].as_str()?;
        Some((method, obj, call_id))
    })
}

pub fn rewrite_url_origin(raw_url: &str, internal_base: &str) -> Result<String, AppError> {
    let base = Url::parse(internal_base)
        .map_err(|e| AppError::Internal(format!("invalid JMAP_INTERNAL_URL: {e}")))?;

    let mut target = if raw_url.starts_with('/') {
        base.join(raw_url)
            .map_err(|e| AppError::MailServerUnavailable(format!("invalid JMAP URL: {e}")))?
    } else {
        Url::parse(raw_url)
            .map_err(|e| AppError::MailServerUnavailable(format!("invalid JMAP URL: {e}")))?
    };

    let _ = target.set_scheme(base.scheme());
    let _ = target.set_host(base.host_str());
    let _ = target.set_port(base.port());

    Ok(target.to_string())
}

pub(super) fn extract_jmap_set_error(result_obj: &Value, key: &str) -> Option<String> {
    let err_obj = result_obj.get("notCreated")?.get(key)?;
    let err_type = err_obj
        .get("type")
        .and_then(|v| v.as_str())
        .unwrap_or("invalidProperties");
    let desc = err_obj
        .get("description")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let props = err_obj
        .get("properties")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|p| p.as_str())
                .collect::<Vec<_>>()
                .join(", ")
        })
        .filter(|s| !s.is_empty());

    match (desc.is_empty(), props) {
        (true, Some(p)) => Some(format!("{err_type} [{p}]")),
        (true, None) => Some(err_type.to_string()),
        (false, Some(p)) => Some(format!("{err_type} [{p}]: {desc}")),
        (false, None) => Some(format!("{err_type}: {desc}")),
    }
}
