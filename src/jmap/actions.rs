use std::collections::HashSet;

use serde_json::{Map, Value, json};

use crate::error::AppError;

use super::{
    ActionRequest, ActionResponse, JMAP_CORE, JMAP_MAIL, JmapClient, MailboxItem,
    extract_method_responses, iter_method_responses,
};

impl JmapClient {
    pub async fn execute_action(
        &self,
        email: &str,
        password: &str,
        req: &ActionRequest,
    ) -> Result<ActionResponse, AppError> {
        let session = self.fetch_session(email, password).await?;
        let account_id = session
            .primary_accounts
            .get(JMAP_MAIL)
            .cloned()
            .ok_or(AppError::InvalidCredentials)?;

        // Handle empty_mailbox separately
        if req.action == "empty_mailbox" {
            let target_mb = req.mailbox_id.as_deref().ok_or_else(|| {
                AppError::BadRequest("mailboxId is required for empty_mailbox".into())
            })?;
            return self
                .empty_mailbox(&session.api_url, &account_id, email, password, target_mb)
                .await;
        }

        let needs_mailboxes = matches!(req.action.as_str(), "archive" | "trash" | "spam");
        let mailboxes = if needs_mailboxes {
            self.fetch_mailboxes_and_quota(email, password)
                .await?
                .mailboxes
        } else {
            vec![]
        };

        // Resolve threadIds -> emailIds if needed
        let mut target_email_ids: Vec<String> = req.email_ids.clone();
        if !req.thread_ids.is_empty() {
            let thread_resp = self
                .call_jmap(
                    &session.api_url,
                    email,
                    password,
                    vec![JMAP_CORE, JMAP_MAIL],
                    vec![json!([
                        "Thread/get",
                        {
                            "accountId": account_id,
                            "ids": req.thread_ids
                        },
                        "t0"
                    ])],
                )
                .await?;
            let responses = extract_method_responses(&thread_resp)?;
            for (method_name, result_obj, call_id) in iter_method_responses(responses) {
                if method_name == "Thread/get" && call_id == "t0" {
                    if let Some(list) = result_obj.get("list").and_then(|v| v.as_array()) {
                        for th in list {
                            if let Some(eids) = th.get("emailIds").and_then(|v| v.as_array()) {
                                for eid in eids {
                                    if let Some(s) = eid.as_str() {
                                        target_email_ids.push(s.to_string());
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        // Deduplicate email IDs
        let mut seen = HashSet::new();
        target_email_ids.retain(|id| seen.insert(id.clone()));

        if target_email_ids.is_empty() {
            return Ok(ActionResponse {
                ok: true,
                affected_emails: 0,
            });
        }

        if req.action == "delete_forever" {
            for chunk in target_email_ids.chunks(100) {
                self.call_jmap(
                    &session.api_url,
                    email,
                    password,
                    vec![JMAP_CORE, JMAP_MAIL],
                    vec![json!([
                        "Email/set",
                        {
                            "accountId": account_id,
                            "destroy": chunk
                        },
                        "d0"
                    ])],
                )
                .await?;
            }
            return Ok(ActionResponse {
                ok: true,
                affected_emails: target_email_ids.len(),
            });
        }

        let patch = build_email_patch(&req.action, &mailboxes, req.target_mailbox_id.as_deref())?;

        for chunk in target_email_ids.chunks(100) {
            let mut update_map = Map::new();
            for eid in chunk {
                update_map.insert(eid.clone(), patch.clone());
            }
            self.call_jmap(
                &session.api_url,
                email,
                password,
                vec![JMAP_CORE, JMAP_MAIL],
                vec![json!([
                    "Email/set",
                    {
                        "accountId": account_id,
                        "update": update_map
                    },
                    "u0"
                ])],
            )
            .await?;
        }

        Ok(ActionResponse {
            ok: true,
            affected_emails: target_email_ids.len(),
        })
    }

    async fn empty_mailbox(
        &self,
        api_url: &str,
        account_id: &str,
        email: &str,
        password: &str,
        mailbox_id: &str,
    ) -> Result<ActionResponse, AppError> {
        let mut total_deleted = 0usize;
        loop {
            let query_resp = self
                .call_jmap(
                    api_url,
                    email,
                    password,
                    vec![JMAP_CORE, JMAP_MAIL],
                    vec![json!([
                        "Email/query",
                        {
                            "accountId": account_id,
                            "filter": { "inMailbox": mailbox_id },
                            "limit": 100
                        },
                        "q0"
                    ])],
                )
                .await?;

            let responses = extract_method_responses(&query_resp)?;
            let mut ids: Vec<String> = Vec::new();
            for (method_name, result_obj, call_id) in iter_method_responses(responses) {
                if method_name == "Email/query" && call_id == "q0" {
                    if let Some(arr) = result_obj.get("ids").and_then(|v| v.as_array()) {
                        ids = arr
                            .iter()
                            .filter_map(|v| v.as_str().map(String::from))
                            .collect();
                    }
                }
            }

            if ids.is_empty() {
                break;
            }

            self.call_jmap(
                api_url,
                email,
                password,
                vec![JMAP_CORE, JMAP_MAIL],
                vec![json!([
                    "Email/set",
                    {
                        "accountId": account_id,
                        "destroy": ids
                    },
                    "d0"
                ])],
            )
            .await?;

            total_deleted += ids.len();
            if ids.len() < 100 {
                break;
            }
        }

        Ok(ActionResponse {
            ok: true,
            affected_emails: total_deleted,
        })
    }
}

pub fn build_email_patch(
    action: &str,
    mailboxes: &[MailboxItem],
    target_mailbox_id: Option<&str>,
) -> Result<Value, AppError> {
    match action {
        "mark_read" => Ok(json!({ "keywords/$seen": true })),
        "mark_unread" => Ok(json!({ "keywords/$seen": null })),
        "star" => Ok(json!({ "keywords/$flagged": true })),
        "unstar" => Ok(json!({ "keywords/$flagged": null })),
        "archive" => {
            let inbox = mailboxes
                .iter()
                .find(|m| m.role.as_deref() == Some("inbox"));
            let archive = mailboxes
                .iter()
                .find(|m| m.role.as_deref() == Some("archive"));
            let mut patch = Map::new();
            if let Some(ib) = inbox {
                patch.insert(format!("mailboxIds/{}", ib.id), Value::Null);
            }
            if let Some(ar) = archive {
                patch.insert(format!("mailboxIds/{}", ar.id), Value::Bool(true));
            }
            if patch.is_empty() {
                return Err(AppError::BadRequest(
                    "No Inbox or Archive mailbox found".into(),
                ));
            }
            Ok(Value::Object(patch))
        }
        "trash" => {
            let trash = mailboxes
                .iter()
                .find(|m| m.role.as_deref() == Some("trash"))
                .ok_or_else(|| AppError::BadRequest("No Trash mailbox found".into()))?;
            Ok(json!({ "mailboxIds": { trash.id.clone(): true } }))
        }
        "spam" => {
            let junk = mailboxes
                .iter()
                .find(|m| m.role.as_deref() == Some("junk"))
                .ok_or_else(|| AppError::BadRequest("No Junk mailbox found".into()))?;
            Ok(json!({ "mailboxIds": { junk.id.clone(): true } }))
        }
        "move" => {
            let target = target_mailbox_id.filter(|s| !s.is_empty()).ok_or_else(|| {
                AppError::BadRequest("targetMailboxId is required for move".into())
            })?;
            Ok(json!({ "mailboxIds": { target.to_string(): true } }))
        }
        "add_mailbox" => {
            let target = target_mailbox_id.filter(|s| !s.is_empty()).ok_or_else(|| {
                AppError::BadRequest("targetMailboxId is required for add_mailbox".into())
            })?;
            let mut patch = Map::new();
            patch.insert(format!("mailboxIds/{target}"), Value::Bool(true));
            Ok(Value::Object(patch))
        }
        "remove_mailbox" => {
            let target = target_mailbox_id.filter(|s| !s.is_empty()).ok_or_else(|| {
                AppError::BadRequest("targetMailboxId is required for remove_mailbox".into())
            })?;
            let mut patch = Map::new();
            patch.insert(format!("mailboxIds/{target}"), Value::Null);
            Ok(Value::Object(patch))
        }
        other => Err(AppError::BadRequest(format!("Unsupported action: {other}"))),
    }
}
