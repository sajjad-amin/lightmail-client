use std::collections::HashSet;

use serde_json::{Map, Value, json};

use crate::error::AppError;

use super::{
    CreateMailboxRequest, JMAP_CORE, JMAP_MAIL, JMAP_QUOTA, JmapClient, MailboxItem,
    MailboxesResponse, QuotaSummary, ReorderMailboxesResponse, UpdateMailboxRequest,
    extract_jmap_set_error, extract_method_responses, iter_method_responses,
};

impl JmapClient {
    pub async fn fetch_mailboxes_and_quota(
        &self,
        email: &str,
        password: &str,
    ) -> Result<MailboxesResponse, AppError> {
        let session = self.fetch_session(email, password).await?;
        let account_id = session
            .primary_accounts
            .get(JMAP_MAIL)
            .cloned()
            .ok_or(AppError::InvalidCredentials)?;

        let has_quota = session.capabilities.contains_key(JMAP_QUOTA);

        let mut using = vec![JMAP_CORE, JMAP_MAIL];
        let mut calls = vec![json!([
            "Mailbox/get",
            {
                "accountId": account_id,
                "properties": [
                    "id",
                    "name",
                    "role",
                    "parentId",
                    "sortOrder",
                    "totalEmails",
                    "unreadEmails",
                    "totalThreads",
                    "unreadThreads"
                ]
            },
            "m0"
        ])];

        if has_quota {
            using.push(JMAP_QUOTA);
            calls.push(json!([
                "Quota/get",
                {
                    "accountId": account_id
                },
                "q0"
            ]));
        }

        let response = self
            .call_jmap(&session.api_url, email, password, using, calls)
            .await?;

        let method_responses = extract_method_responses(&response)?;

        let mut mailboxes: Vec<MailboxItem> = Vec::new();
        let mut quota: Option<QuotaSummary> = None;

        for (method_name, result_obj, call_id) in iter_method_responses(method_responses) {
            if method_name == "Mailbox/get" && call_id == "m0" {
                if let Some(list_val) = result_obj.get("list").cloned() {
                    mailboxes = serde_json::from_value(list_val).unwrap_or_default();
                }
            } else if method_name == "Quota/get" && call_id == "q0" {
                if let Some(list_arr) = result_obj.get("list").and_then(|v| v.as_array()) {
                    quota = extract_storage_quota(list_arr);
                }
            }
        }

        mailboxes.sort_by(|a, b| {
            a.sort_order
                .cmp(&b.sort_order)
                .then_with(|| role_rank(a.role.as_deref()).cmp(&role_rank(b.role.as_deref())))
                .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
        });

        Ok(MailboxesResponse { mailboxes, quota })
    }

    pub async fn fetch_inbox_unread(
        &self,
        email: &str,
        password: &str,
    ) -> Result<(u64, u64), AppError> {
        let session = self.fetch_session(email, password).await?;
        let account_id = session
            .primary_accounts
            .get(JMAP_MAIL)
            .cloned()
            .ok_or(AppError::InvalidCredentials)?;

        let response = self
            .call_jmap(
                &session.api_url,
                email,
                password,
                vec![JMAP_CORE, JMAP_MAIL],
                vec![json!([
                    "Mailbox/get",
                    {
                        "accountId": account_id,
                        "properties": ["id", "name", "role", "unreadThreads", "unreadEmails"]
                    },
                    "m0"
                ])],
            )
            .await?;

        let method_responses = extract_method_responses(&response)?;
        for (method_name, result_obj, call_id) in iter_method_responses(method_responses) {
            if method_name == "Mailbox/get" && call_id == "m0" {
                if let Some(list_val) = result_obj.get("list").cloned() {
                    let mailboxes: Vec<MailboxItem> =
                        serde_json::from_value(list_val).unwrap_or_default();
                    if let Some(inbox) = mailboxes
                        .iter()
                        .find(|m| m.role.as_deref() == Some("inbox"))
                    {
                        return Ok((inbox.unread_threads, inbox.unread_emails));
                    }
                    return Ok((0, 0));
                }
            }
        }

        Ok((0, 0))
    }

    pub async fn create_mailbox(
        &self,
        email: &str,
        password: &str,
        req: &CreateMailboxRequest,
    ) -> Result<MailboxItem, AppError> {
        let trimmed = req.name.trim();
        if trimmed.is_empty() {
            return Err(AppError::BadRequest("Folder name is required.".into()));
        }

        let session = self.fetch_session(email, password).await?;
        let account_id = session
            .primary_accounts
            .get(JMAP_MAIL)
            .cloned()
            .ok_or(AppError::InvalidCredentials)?;

        let set_args = build_mailbox_create_args(&account_id, trimmed, req.parent_id.as_deref());
        let response = self
            .call_jmap(
                &session.api_url,
                email,
                password,
                vec![JMAP_CORE, JMAP_MAIL],
                vec![
                    json!(["Mailbox/set", set_args, "mc0"]),
                    json!([
                        "Mailbox/get",
                        {
                            "accountId": account_id,
                            "#ids": {
                                "resultOf": "mc0",
                                "name": "Mailbox/set",
                                "path": "/created/new_mb/id"
                            }
                        },
                        "mg0"
                    ]),
                ],
            )
            .await?;

        let method_responses = extract_method_responses(&response)?;
        parse_created_mailbox_response(method_responses, req)
    }

    pub async fn rename_mailbox(
        &self,
        email: &str,
        password: &str,
        mailbox_id: &str,
        req: &UpdateMailboxRequest,
    ) -> Result<MailboxItem, AppError> {
        let trimmed = req.name.trim();
        if trimmed.is_empty() {
            return Err(AppError::BadRequest("Folder name is required.".into()));
        }

        let mailboxes = self
            .fetch_mailboxes_and_quota(email, password)
            .await?
            .mailboxes;
        let existing = mailboxes
            .iter()
            .find(|m| m.id == mailbox_id)
            .ok_or_else(|| AppError::NotFound(format!("Folder '{mailbox_id}' not found")))?;
        if existing.role.is_some() {
            return Err(AppError::BadRequest(
                "System folders cannot be renamed.".into(),
            ));
        }

        let session = self.fetch_session(email, password).await?;
        let account_id = session
            .primary_accounts
            .get(JMAP_MAIL)
            .cloned()
            .ok_or(AppError::InvalidCredentials)?;

        let set_args = build_mailbox_rename_args(&account_id, mailbox_id, trimmed);
        let response = self
            .call_jmap(
                &session.api_url,
                email,
                password,
                vec![JMAP_CORE, JMAP_MAIL],
                vec![
                    json!(["Mailbox/set", set_args, "mu0"]),
                    json!([
                        "Mailbox/get",
                        {
                            "accountId": account_id,
                            "ids": [mailbox_id]
                        },
                        "mg0"
                    ]),
                ],
            )
            .await?;

        let method_responses = extract_method_responses(&response)?;
        for (method_name, result_obj, call_id) in iter_method_responses(method_responses) {
            if method_name == "Mailbox/set" && call_id == "mu0" {
                if let Some(err_obj) = result_obj.get("notUpdated").and_then(|n| n.get(mailbox_id))
                {
                    let desc = err_obj
                        .get("description")
                        .and_then(|v| v.as_str())
                        .or_else(|| err_obj.get("type").and_then(|v| v.as_str()))
                        .unwrap_or("Failed to rename folder");
                    return Err(AppError::BadRequest(desc.to_string()));
                }
            } else if method_name == "Mailbox/get" && call_id == "mg0" {
                if let Some(list_val) = result_obj.get("list").cloned() {
                    let list: Vec<MailboxItem> =
                        serde_json::from_value(list_val).unwrap_or_default();
                    if let Some(first) = list.into_iter().next() {
                        return Ok(first);
                    }
                }
            }
        }

        Err(AppError::NotFound(format!(
            "Folder '{mailbox_id}' not found"
        )))
    }

    pub async fn delete_mailbox(
        &self,
        email: &str,
        password: &str,
        mailbox_id: &str,
    ) -> Result<(), AppError> {
        let mailboxes = self
            .fetch_mailboxes_and_quota(email, password)
            .await?
            .mailboxes;
        let existing = mailboxes
            .iter()
            .find(|m| m.id == mailbox_id)
            .ok_or_else(|| AppError::NotFound(format!("Folder '{mailbox_id}' not found")))?;
        if existing.role.is_some() {
            return Err(AppError::BadRequest(
                "System folders cannot be deleted.".into(),
            ));
        }

        let session = self.fetch_session(email, password).await?;
        let account_id = session
            .primary_accounts
            .get(JMAP_MAIL)
            .cloned()
            .ok_or(AppError::InvalidCredentials)?;

        let set_args = build_mailbox_delete_args(&account_id, mailbox_id);
        let response = self
            .call_jmap(
                &session.api_url,
                email,
                password,
                vec![JMAP_CORE, JMAP_MAIL],
                vec![json!(["Mailbox/set", set_args, "md0"])],
            )
            .await?;

        let method_responses = extract_method_responses(&response)?;
        for (method_name, result_obj, call_id) in iter_method_responses(method_responses) {
            if method_name == "Mailbox/set" && call_id == "md0" {
                if let Some(err_obj) = result_obj
                    .get("notDestroyed")
                    .and_then(|n| n.get(mailbox_id))
                {
                    let err_type = err_obj
                        .get("type")
                        .and_then(|v| v.as_str())
                        .unwrap_or("mailboxHasEmail");
                    let msg = if err_type == "mailboxHasEmail" {
                        "Folder still contains messages. Move or delete them first.".to_string()
                    } else {
                        err_obj
                            .get("description")
                            .and_then(|v| v.as_str())
                            .unwrap_or(err_type)
                            .to_string()
                    };
                    return Err(AppError::BadRequest(msg));
                }
            }
        }

        Ok(())
    }

    pub async fn reorder_mailboxes(
        &self,
        email: &str,
        password: &str,
        ordered_ids: &[String],
    ) -> Result<ReorderMailboxesResponse, AppError> {
        let mailboxes = self
            .fetch_mailboxes_and_quota(email, password)
            .await?
            .mailboxes;
        let custom_set: HashSet<&str> = mailboxes
            .iter()
            .filter(|m| m.role.is_none())
            .map(|m| m.id.as_str())
            .collect();

        let valid_ids: Vec<String> = ordered_ids
            .iter()
            .filter(|id| custom_set.contains(id.as_str()))
            .cloned()
            .collect();

        if valid_ids.is_empty() {
            return Ok(ReorderMailboxesResponse {
                ok: true,
                persisted_on_server: true,
            });
        }

        let session = self.fetch_session(email, password).await?;
        let account_id = session
            .primary_accounts
            .get(JMAP_MAIL)
            .cloned()
            .ok_or(AppError::InvalidCredentials)?;

        let set_args = build_reorder_mailboxes_patch(&account_id, &valid_ids);
        let response = match self
            .call_jmap(
                &session.api_url,
                email,
                password,
                vec![JMAP_CORE, JMAP_MAIL],
                vec![json!(["Mailbox/set", set_args, "mr0"])],
            )
            .await
        {
            Ok(resp) => resp,
            Err(_) => {
                return Ok(ReorderMailboxesResponse {
                    ok: true,
                    persisted_on_server: false,
                });
            }
        };

        let mut persisted_on_server = true;
        if let Ok(method_responses) = extract_method_responses(&response) {
            for (method_name, result_obj, call_id) in iter_method_responses(method_responses) {
                if call_id == "mr0" {
                    if method_name == "error" {
                        persisted_on_server = false;
                    } else if method_name == "Mailbox/set" {
                        if let Some(not_updated) =
                            result_obj.get("notUpdated").and_then(|v| v.as_object())
                        {
                            if !not_updated.is_empty() {
                                persisted_on_server = false;
                            }
                        }
                    }
                }
            }
        } else {
            persisted_on_server = false;
        }

        Ok(ReorderMailboxesResponse {
            ok: true,
            persisted_on_server,
        })
    }
}

fn role_rank(role: Option<&str>) -> u8 {
    match role {
        Some("inbox") => 0,
        Some("drafts") => 1,
        Some("sent") => 2,
        Some("archive") => 3,
        Some("junk") => 4,
        Some("trash") => 5,
        _ => 10,
    }
}

fn extract_storage_quota(list: &[Value]) -> Option<QuotaSummary> {
    let preferred = list
        .iter()
        .find(|q| q.get("resourceType").and_then(|v| v.as_str()) == Some("octets"))
        .or_else(|| list.first())?;

    let used = preferred.get("used").and_then(|v| v.as_u64())?;
    let limit = preferred
        .get("hardLimit")
        .or_else(|| preferred.get("softLimit"))
        .and_then(|v| v.as_u64());
    let resource_type = preferred
        .get("resourceType")
        .and_then(|v| v.as_str())
        .unwrap_or("octets")
        .to_string();

    Some(QuotaSummary {
        used,
        limit,
        resource_type,
    })
}

/// Rewrites `raw_url`'s scheme, host, and port to match `internal_base`,
/// preserving the path and query string.

pub fn build_mailbox_create_args(account_id: &str, name: &str, parent_id: Option<&str>) -> Value {
    let mut mb = Map::new();
    mb.insert("name".into(), Value::String(name.to_string()));
    if let Some(pid) = parent_id.filter(|s| !s.trim().is_empty()) {
        mb.insert("parentId".into(), Value::String(pid.to_string()));
    }
    json!({
        "accountId": account_id,
        "create": {
            "new_mb": Value::Object(mb)
        }
    })
}

pub fn build_mailbox_rename_args(account_id: &str, mailbox_id: &str, name: &str) -> Value {
    json!({
        "accountId": account_id,
        "update": {
            mailbox_id: {
                "name": name
            }
        }
    })
}

pub fn build_mailbox_delete_args(account_id: &str, mailbox_id: &str) -> Value {
    json!({
        "accountId": account_id,
        "destroy": [mailbox_id],
        "onDestroyRemoveEmails": false
    })
}

pub fn build_reorder_mailboxes_patch(account_id: &str, ordered_ids: &[String]) -> Value {
    let mut update = Map::new();
    for (idx, id) in ordered_ids.iter().enumerate() {
        let sort_order = 100 + (idx as i64) * 10;
        update.insert(id.clone(), json!({ "sortOrder": sort_order }));
    }
    json!({
        "accountId": account_id,
        "update": Value::Object(update)
    })
}

pub fn parse_created_mailbox_response(
    method_responses: &[Value],
    req: &CreateMailboxRequest,
) -> Result<MailboxItem, AppError> {
    let mut created_id: Option<String> = None;

    for (method_name, result_obj, call_id) in iter_method_responses(method_responses) {
        if method_name == "Mailbox/set" && call_id == "mc0" {
            if let Some(err_desc) = extract_jmap_set_error(result_obj, "new_mb") {
                return Err(AppError::BadRequest(err_desc));
            }
            if let Some(id) = result_obj
                .get("created")
                .and_then(|c| c.get("new_mb"))
                .and_then(|m| m.get("id"))
                .and_then(|v| v.as_str())
            {
                created_id = Some(id.to_string());
            }
        } else if method_name == "Mailbox/get" && call_id == "mg0" {
            if let Some(list_val) = result_obj.get("list").cloned() {
                if let Ok(list) = serde_json::from_value::<Vec<MailboxItem>>(list_val) {
                    if let Some(first) = list.into_iter().next() {
                        return Ok(first);
                    }
                }
            }
        }
    }

    if let Some(id) = created_id {
        return Ok(MailboxItem {
            id,
            name: req.name.trim().to_string(),
            role: None,
            parent_id: req.parent_id.clone(),
            sort_order: 0,
            total_emails: 0,
            unread_emails: 0,
            total_threads: 0,
            unread_threads: 0,
        });
    }

    Err(AppError::MailServerUnavailable(
        "failed to create folder via Mailbox/set".into(),
    ))
}
