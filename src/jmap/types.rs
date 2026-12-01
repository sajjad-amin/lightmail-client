use std::collections::HashMap;

use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JmapSession {
    pub capabilities: HashMap<String, Value>,
    pub accounts: HashMap<String, JmapAccountInfo>,
    pub primary_accounts: HashMap<String, String>,
    pub username: String,
    pub api_url: String,
    pub download_url: String,
    pub upload_url: String,
    pub event_source_url: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JmapAccountInfo {
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub is_personal: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MailboxItem {
    pub id: String,
    pub name: String,
    pub role: Option<String>,
    pub parent_id: Option<String>,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub sort_order: i64,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub total_emails: u64,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub unread_emails: u64,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub total_threads: u64,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub unread_threads: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QuotaSummary {
    pub used: u64,
    pub limit: Option<u64>,
    pub resource_type: String,
}

#[derive(Debug, Clone)]
pub struct VerifiedAccount {
    pub jmap_account_id: String,
    pub display_name: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MailboxesResponse {
    pub mailboxes: Vec<MailboxItem>,
    pub quota: Option<QuotaSummary>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateMailboxRequest {
    pub name: String,
    pub parent_id: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateMailboxRequest {
    pub name: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReorderMailboxesRequest {
    #[serde(default)]
    pub ordered_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReorderMailboxesResponse {
    pub ok: bool,
    pub persisted_on_server: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EmailAddress {
    pub name: Option<String>,
    pub email: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ThreadSummary {
    pub thread_id: String,
    pub subject: String,
    pub participants: Vec<EmailAddress>,
    pub snippet: String,
    pub latest_received_at: String,
    pub message_count: usize,
    pub unread_count: usize,
    pub is_starred: bool,
    pub has_attachment: bool,
    pub total_size: u64,
    pub email_ids: Vec<String>,
    pub mailbox_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ThreadsPageResponse {
    pub threads: Vec<ThreadSummary>,
    pub total: u64,
    pub position: u32,
    pub limit: u32,
    pub has_more: bool,
}

#[derive(Debug, Clone, Default)]
pub struct ThreadQueryParams {
    pub mailbox_id: Option<String>,
    pub query: Option<String>,
    pub from: Option<String>,
    pub to: Option<String>,
    pub subject: Option<String>,
    pub before: Option<String>,
    pub after: Option<String>,
    pub unread_only: bool,
    pub read_only: bool,
    pub starred_only: bool,
    pub has_attachment: bool,
    pub min_size: Option<u64>,
    pub max_size: Option<u64>,
    pub scope: Option<String>,
    pub exclude_mailbox_ids: Vec<String>,
    pub position: u32,
    pub limit: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AttachmentPart {
    pub blob_id: String,
    pub name: String,
    pub r#type: String,
    pub size: u64,
    pub cid: Option<String>,
    pub disposition: Option<String>,
}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct MessageSecurityInfo {
    pub return_path: Option<String>,
    pub mailed_by: Option<String>,
    pub signed_by: Option<String>,
    pub spf: String,
    pub dkim: String,
    pub dmarc: String,
    pub tls_encrypted: bool,
    pub received_hops: Vec<String>,
    pub authentication_results: Option<String>,
    pub mailer: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ThreadMessage {
    pub id: String,
    pub blob_id: String,
    pub thread_id: String,
    pub mailbox_ids: HashMap<String, bool>,
    pub keywords: HashMap<String, bool>,
    pub size: u64,
    pub received_at: String,
    pub sent_at: Option<String>,
    pub message_id: Vec<String>,
    pub in_reply_to: Vec<String>,
    pub references: Vec<String>,
    pub from: Vec<EmailAddress>,
    pub to: Vec<EmailAddress>,
    pub cc: Vec<EmailAddress>,
    pub reply_to: Vec<EmailAddress>,
    pub subject: String,
    pub preview: String,
    pub has_attachment: bool,
    pub text_body: Option<String>,
    pub html_body: Option<String>,
    pub inline_parts: Vec<AttachmentPart>,
    pub attachments: Vec<AttachmentPart>,
    pub security_info: MessageSecurityInfo,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ThreadDetailResponse {
    pub thread_id: String,
    pub subject: String,
    pub mailbox_ids: Vec<String>,
    pub messages: Vec<ThreadMessage>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActionRequest {
    pub action: String,
    #[serde(default)]
    pub email_ids: Vec<String>,
    #[serde(default)]
    pub thread_ids: Vec<String>,
    pub target_mailbox_id: Option<String>,
    pub mailbox_id: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActionResponse {
    pub ok: bool,
    pub affected_emails: usize,
}

fn deserialize_null_default<'de, D, T>(deserializer: D) -> Result<T, D::Error>
where
    T: Default + Deserialize<'de>,
    D: serde::Deserializer<'de>,
{
    let opt = Option::deserialize(deserializer)?;
    Ok(opt.unwrap_or_default())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IdentityItem {
    pub id: String,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub name: String,
    pub email: String,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub reply_to: Vec<EmailAddress>,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub bcc: Vec<EmailAddress>,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub text_signature: String,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub html_signature: String,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub may_delete: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateIdentityRequest {
    #[serde(default)]
    pub name: String,
    pub email: String,
    #[serde(default)]
    pub reply_to: Vec<EmailAddress>,
    #[serde(default)]
    pub text_signature: String,
    #[serde(default)]
    pub html_signature: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateIdentityRequest {
    pub name: Option<String>,
    pub reply_to: Option<Vec<EmailAddress>>,
    pub text_signature: Option<String>,
    pub html_signature: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UploadedBlobResponse {
    pub blob_id: String,
    pub r#type: String,
    pub size: u64,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ComposeAttachment {
    pub blob_id: String,
    pub name: String,
    pub r#type: String,
    pub size: u64,
    #[serde(default)]
    pub cid: Option<String>,
    #[serde(default)]
    pub disposition: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftRequest {
    pub draft_id: Option<String>,
    pub identity_id: Option<String>,
    #[serde(default)]
    pub from: Vec<EmailAddress>,
    #[serde(default)]
    pub to: Vec<EmailAddress>,
    #[serde(default)]
    pub cc: Vec<EmailAddress>,
    #[serde(default)]
    pub bcc: Vec<EmailAddress>,
    #[serde(default)]
    pub subject: String,
    #[serde(default)]
    pub html_body: Option<String>,
    #[serde(default)]
    pub text_body: Option<String>,
    #[serde(default)]
    pub in_reply_to: Vec<String>,
    #[serde(default)]
    pub references: Vec<String>,
    #[serde(default)]
    pub attachments: Vec<ComposeAttachment>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftResponse {
    pub draft_id: String,
    pub thread_id: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SendMessageRequest {
    pub draft_id: Option<String>,
    pub identity_id: String,
    #[serde(default)]
    pub from: Vec<EmailAddress>,
    #[serde(default)]
    pub to: Vec<EmailAddress>,
    #[serde(default)]
    pub cc: Vec<EmailAddress>,
    #[serde(default)]
    pub bcc: Vec<EmailAddress>,
    #[serde(default)]
    pub subject: String,
    #[serde(default)]
    pub html_body: Option<String>,
    #[serde(default)]
    pub text_body: Option<String>,
    #[serde(default)]
    pub in_reply_to: Vec<String>,
    #[serde(default)]
    pub references: Vec<String>,
    #[serde(default)]
    pub attachments: Vec<ComposeAttachment>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SendMessageResponse {
    pub ok: bool,
    pub email_id: String,
    pub submission_id: String,
}

pub struct UploadTarget {
    pub internal_upload_url: String,
    pub max_upload_bytes: u64,
}
