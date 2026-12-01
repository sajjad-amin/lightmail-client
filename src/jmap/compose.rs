use std::collections::HashSet;

use serde_json::{Map, Value, json};

use crate::error::AppError;

use super::{
    ComposeAttachment, CreateIdentityRequest, DraftRequest, DraftResponse, EmailAddress,
    IdentityItem, JMAP_CORE, JMAP_MAIL, JMAP_SUBMISSION, JmapClient, SendMessageRequest,
    SendMessageResponse, UpdateIdentityRequest, extract_jmap_set_error, extract_method_responses,
    iter_method_responses,
};

impl JmapClient {
    pub async fn fetch_identities(
        &self,
        email: &str,
        password: &str,
    ) -> Result<Vec<IdentityItem>, AppError> {
        let session = self.fetch_session(email, password).await?;
        let account_id = session
            .primary_accounts
            .get(JMAP_SUBMISSION)
            .or_else(|| session.primary_accounts.get(JMAP_MAIL))
            .cloned()
            .ok_or(AppError::InvalidCredentials)?;

        let response = self
            .call_jmap(
                &session.api_url,
                email,
                password,
                vec![JMAP_CORE, JMAP_SUBMISSION],
                vec![json!([
                    "Identity/get",
                    {
                        "accountId": account_id,
                        "properties": [
                            "id",
                            "name",
                            "email",
                            "replyTo",
                            "bcc",
                            "textSignature",
                            "htmlSignature",
                            "mayDelete"
                        ]
                    },
                    "i0"
                ])],
            )
            .await?;

        let method_responses = extract_method_responses(&response)?;
        let mut identities: Vec<IdentityItem> = Vec::new();
        for (method_name, result_obj, call_id) in iter_method_responses(method_responses) {
            if method_name == "Identity/get" && call_id == "i0" {
                if let Some(list_val) = result_obj.get("list").cloned() {
                    identities = serde_json::from_value(list_val).map_err(|e| {
                        AppError::MailServerUnavailable(format!("invalid Identity/get list: {e}"))
                    })?;
                }
            } else if method_name == "error" && call_id == "i0" {
                let desc = result_obj
                    .get("description")
                    .and_then(|v| v.as_str())
                    .or_else(|| result_obj.get("type").and_then(|v| v.as_str()))
                    .unwrap_or("Identity/get failed");
                return Err(AppError::BadRequest(desc.to_string()));
            }
        }

        // Auto-create a default identity if the JMAP server returned an empty list
        if identities.is_empty() {
            let create_req = CreateIdentityRequest {
                name: String::new(),
                email: email.to_string(),
                reply_to: vec![],
                text_signature: String::new(),
                html_signature: String::new(),
            };
            if let Ok(created) = self
                .create_identity_with_session(
                    &session.api_url,
                    &account_id,
                    email,
                    password,
                    &create_req,
                )
                .await
            {
                identities.push(created);
            }
        }

        // Primary account email first, then non-deletable, then alphabetical
        let primary_lower = email.to_lowercase();
        identities.sort_by(|a, b| {
            let a_is_primary = a.email.to_lowercase() == primary_lower;
            let b_is_primary = b.email.to_lowercase() == primary_lower;
            b_is_primary
                .cmp(&a_is_primary)
                .then_with(|| a.may_delete.cmp(&b.may_delete))
                .then_with(|| a.email.to_lowercase().cmp(&b.email.to_lowercase()))
        });

        Ok(identities)
    }

    pub async fn create_identity(
        &self,
        email: &str,
        password: &str,
        req: &CreateIdentityRequest,
    ) -> Result<IdentityItem, AppError> {
        let session = self.fetch_session(email, password).await?;
        let account_id = session
            .primary_accounts
            .get(JMAP_SUBMISSION)
            .or_else(|| session.primary_accounts.get(JMAP_MAIL))
            .cloned()
            .ok_or(AppError::InvalidCredentials)?;

        self.create_identity_with_session(&session.api_url, &account_id, email, password, req)
            .await
    }

    async fn create_identity_with_session(
        &self,
        api_url: &str,
        account_id: &str,
        email: &str,
        password: &str,
        req: &CreateIdentityRequest,
    ) -> Result<IdentityItem, AppError> {
        let mut obj = Map::new();
        obj.insert("name".into(), Value::String(req.name.trim().to_string()));
        obj.insert("email".into(), Value::String(req.email.trim().to_string()));
        let rt = clean_email_addrs(&req.reply_to);
        if !rt.is_empty() {
            obj.insert("replyTo".into(), Value::Array(rt));
        }
        if !req.text_signature.is_empty() {
            obj.insert(
                "textSignature".into(),
                Value::String(req.text_signature.clone()),
            );
        }
        if !req.html_signature.is_empty() {
            obj.insert(
                "htmlSignature".into(),
                Value::String(req.html_signature.clone()),
            );
        }

        let response = self
            .call_jmap(
                api_url,
                email,
                password,
                vec![JMAP_CORE, JMAP_SUBMISSION],
                vec![
                    json!([
                        "Identity/set",
                        {
                            "accountId": account_id,
                            "create": {
                                "default": Value::Object(obj)
                            }
                        },
                        "ic0"
                    ]),
                    json!([
                        "Identity/get",
                        {
                            "accountId": account_id,
                            "#ids": {
                                "resultOf": "ic0",
                                "name": "Identity/set",
                                "path": "/created/default/id"
                            }
                        },
                        "ig0"
                    ]),
                ],
            )
            .await?;

        let method_responses = extract_method_responses(&response)?;
        for (method_name, result_obj, call_id) in iter_method_responses(method_responses) {
            if method_name == "Identity/set" && call_id == "ic0" {
                if let Some(err_desc) = extract_jmap_set_error(result_obj, "default") {
                    return Err(AppError::BadRequest(err_desc));
                }
            } else if method_name == "Identity/get" && call_id == "ig0" {
                if let Some(list_val) = result_obj.get("list").cloned() {
                    let list: Vec<IdentityItem> =
                        serde_json::from_value(list_val).unwrap_or_default();
                    if let Some(first) = list.into_iter().next() {
                        return Ok(first);
                    }
                }
            }
        }

        Err(AppError::MailServerUnavailable(
            "failed to create identity via Identity/set".into(),
        ))
    }

    pub async fn update_identity(
        &self,
        email: &str,
        password: &str,
        identity_id: &str,
        req: &UpdateIdentityRequest,
    ) -> Result<IdentityItem, AppError> {
        let session = self.fetch_session(email, password).await?;
        let account_id = session
            .primary_accounts
            .get(JMAP_SUBMISSION)
            .or_else(|| session.primary_accounts.get(JMAP_MAIL))
            .cloned()
            .ok_or(AppError::InvalidCredentials)?;

        let patch = build_identity_update_patch(req);
        let response = self
            .call_jmap(
                &session.api_url,
                email,
                password,
                vec![JMAP_CORE, JMAP_SUBMISSION],
                vec![
                    json!([
                        "Identity/set",
                        {
                            "accountId": account_id,
                            "update": {
                                identity_id: patch
                            }
                        },
                        "iu0"
                    ]),
                    json!([
                        "Identity/get",
                        {
                            "accountId": account_id,
                            "ids": [identity_id]
                        },
                        "ig0"
                    ]),
                ],
            )
            .await?;

        let method_responses = extract_method_responses(&response)?;
        for (method_name, result_obj, call_id) in iter_method_responses(method_responses) {
            if method_name == "Identity/set" && call_id == "iu0" {
                if let Some(err_obj) = result_obj
                    .get("notUpdated")
                    .and_then(|n| n.get(identity_id))
                {
                    let desc = err_obj
                        .get("description")
                        .and_then(|v| v.as_str())
                        .or_else(|| err_obj.get("type").and_then(|v| v.as_str()))
                        .unwrap_or("Failed to update identity");
                    return Err(AppError::BadRequest(desc.to_string()));
                }
            } else if method_name == "Identity/get" && call_id == "ig0" {
                if let Some(list_val) = result_obj.get("list").cloned() {
                    let list: Vec<IdentityItem> =
                        serde_json::from_value(list_val).unwrap_or_default();
                    if let Some(first) = list.into_iter().next() {
                        return Ok(first);
                    }
                }
            } else if method_name == "error" && call_id == "iu0" {
                let desc = result_obj
                    .get("description")
                    .and_then(|v| v.as_str())
                    .unwrap_or("Identity/set failed");
                return Err(AppError::BadRequest(desc.to_string()));
            }
        }

        Err(AppError::NotFound(format!(
            "Identity '{identity_id}' not found"
        )))
    }

    pub async fn save_draft(
        &self,
        email: &str,
        password: &str,
        req: &DraftRequest,
    ) -> Result<DraftResponse, AppError> {
        let session = self.fetch_session(email, password).await?;
        let account_id = session
            .primary_accounts
            .get(JMAP_MAIL)
            .cloned()
            .ok_or(AppError::InvalidCredentials)?;

        let mailboxes = self
            .fetch_mailboxes_and_quota(email, password)
            .await?
            .mailboxes;
        let drafts_mb = mailboxes
            .iter()
            .find(|m| m.role.as_deref() == Some("drafts"))
            .ok_or_else(|| AppError::BadRequest("No Drafts mailbox found".into()))?;

        let from_addrs = if !req.from.is_empty() {
            req.from.clone()
        } else {
            vec![EmailAddress {
                name: None,
                email: Some(email.to_string()),
            }]
        };

        let email_obj = build_email_create_object(
            &drafts_mb.id,
            &from_addrs,
            &req.to,
            &req.cc,
            &req.bcc,
            &req.subject,
            req.html_body.as_deref(),
            req.text_body.as_deref(),
            &req.in_reply_to,
            &req.references,
            &req.attachments,
        );

        let mut set_args = json!({
            "accountId": account_id,
            "create": {
                "draft_msg": email_obj
            }
        });

        if let Some(old_id) = req.draft_id.as_deref().filter(|s| !s.trim().is_empty()) {
            set_args["destroy"] = json!([old_id]);
        }

        let response = self
            .call_jmap(
                &session.api_url,
                email,
                password,
                vec![JMAP_CORE, JMAP_MAIL],
                vec![json!(["Email/set", set_args, "d0"])],
            )
            .await?;

        let method_responses = extract_method_responses(&response)?;
        for (method_name, result_obj, call_id) in iter_method_responses(method_responses) {
            if method_name == "Email/set" && call_id == "d0" {
                if let Some(created) = result_obj.get("created").and_then(|c| c.get("draft_msg")) {
                    let draft_id = created
                        .get("id")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string();
                    let thread_id = created
                        .get("threadId")
                        .and_then(|v| v.as_str())
                        .map(String::from);
                    if !draft_id.is_empty() {
                        return Ok(DraftResponse {
                            draft_id,
                            thread_id,
                        });
                    }
                }
                if let Some(err_desc) = extract_jmap_set_error(result_obj, "draft_msg") {
                    return Err(AppError::BadRequest(err_desc));
                }
            } else if method_name == "error" && call_id == "d0" {
                let desc = result_obj
                    .get("description")
                    .and_then(|v| v.as_str())
                    .unwrap_or("Failed to save draft");
                return Err(AppError::BadRequest(desc.to_string()));
            }
        }

        Err(AppError::MailServerUnavailable(
            "missing Email/set response while saving draft".into(),
        ))
    }

    pub async fn delete_draft(
        &self,
        email: &str,
        password: &str,
        email_id: &str,
    ) -> Result<(), AppError> {
        let session = self.fetch_session(email, password).await?;
        let account_id = session
            .primary_accounts
            .get(JMAP_MAIL)
            .cloned()
            .ok_or(AppError::InvalidCredentials)?;

        self.call_jmap(
            &session.api_url,
            email,
            password,
            vec![JMAP_CORE, JMAP_MAIL],
            vec![json!([
                "Email/set",
                {
                    "accountId": account_id,
                    "destroy": [email_id]
                },
                "d0"
            ])],
        )
        .await?;

        Ok(())
    }

    pub async fn send_message(
        &self,
        email: &str,
        password: &str,
        req: &SendMessageRequest,
    ) -> Result<SendMessageResponse, AppError> {
        let has_recipient = [&req.to, &req.cc, &req.bcc].iter().any(|list| {
            list.iter()
                .any(|a| a.email.as_deref().is_some_and(|e| !e.trim().is_empty()))
        });
        if !has_recipient {
            return Err(AppError::BadRequest(
                "At least one recipient (To, Cc, or Bcc) is required.".into(),
            ));
        }

        let session = self.fetch_session(email, password).await?;
        let account_id = session
            .primary_accounts
            .get(JMAP_MAIL)
            .cloned()
            .ok_or(AppError::InvalidCredentials)?;

        let mailboxes = self
            .fetch_mailboxes_and_quota(email, password)
            .await?
            .mailboxes;
        let drafts_mb = mailboxes
            .iter()
            .find(|m| m.role.as_deref() == Some("drafts"))
            .ok_or_else(|| AppError::BadRequest("No Drafts mailbox found".into()))?;
        let sent_mb_id = mailboxes
            .iter()
            .find(|m| m.role.as_deref() == Some("sent"))
            .map(|m| m.id.as_str());

        let identities = self.fetch_identities(email, password).await?;
        let chosen_identity = identities
            .iter()
            .find(|i| i.id == req.identity_id)
            .ok_or_else(|| AppError::BadRequest("Invalid or unknown sender identity.".into()))?;

        let from_addrs = if !req.from.is_empty() {
            req.from.clone()
        } else {
            vec![EmailAddress {
                name: if chosen_identity.name.trim().is_empty() {
                    None
                } else {
                    Some(chosen_identity.name.clone())
                },
                email: Some(chosen_identity.email.clone()),
            }]
        };

        let calls =
            build_send_method_calls(&account_id, &drafts_mb.id, sent_mb_id, req, from_addrs);

        let response = self
            .call_jmap(
                &session.api_url,
                email,
                password,
                vec![JMAP_CORE, JMAP_MAIL, JMAP_SUBMISSION],
                calls,
            )
            .await?;

        let method_responses = extract_method_responses(&response)?;
        let mut created_email_id: Option<String> = None;
        let mut created_sub_id: Option<String> = None;

        for (method_name, result_obj, call_id) in iter_method_responses(method_responses) {
            match (method_name, call_id) {
                ("Email/set", "c0") => {
                    if let Some(id) = result_obj
                        .get("created")
                        .and_then(|c| c.get("new_msg"))
                        .and_then(|m| m.get("id"))
                        .and_then(|v| v.as_str())
                    {
                        created_email_id = Some(id.to_string());
                    } else if let Some(err_desc) = extract_jmap_set_error(result_obj, "new_msg") {
                        tracing::warn!(detail = %err_desc, "JMAP Email/set notCreated on send");
                        return Err(AppError::BadRequest(format!(
                            "Failed to create message: {err_desc}"
                        )));
                    }
                }
                ("EmailSubmission/set", "c1") => {
                    if let Some(id) = result_obj
                        .get("created")
                        .and_then(|c| c.get("sub0"))
                        .and_then(|m| m.get("id"))
                        .and_then(|v| v.as_str())
                    {
                        created_sub_id = Some(id.to_string());
                    } else if let Some(err_desc) = extract_jmap_set_error(result_obj, "sub0") {
                        tracing::warn!(detail = %err_desc, "JMAP EmailSubmission/set notCreated on send");
                        return Err(AppError::BadRequest(format!(
                            "Mail submission rejected: {err_desc}"
                        )));
                    }
                }
                ("error", _) => {
                    let desc = result_obj
                        .get("description")
                        .and_then(|v| v.as_str())
                        .or_else(|| result_obj.get("type").and_then(|v| v.as_str()))
                        .unwrap_or("JMAP submission error");
                    tracing::warn!(detail = %desc, "JMAP method error on send");
                    return Err(AppError::BadRequest(desc.to_string()));
                }
                _ => {}
            }
        }

        match (created_email_id, created_sub_id) {
            (Some(email_id), Some(submission_id)) => Ok(SendMessageResponse {
                ok: true,
                email_id,
                submission_id,
            }),
            _ => Err(AppError::MailServerUnavailable(
                "incomplete EmailSubmission/set response".into(),
            )),
        }
    }
}

pub fn html_to_plain_text(html: &str) -> String {
    let mut out = String::with_capacity(html.len());
    let mut in_tag = false;
    let mut tag_buf = String::new();

    for ch in html.chars() {
        if ch == '<' {
            in_tag = true;
            tag_buf.clear();
            continue;
        }
        if ch == '>' && in_tag {
            in_tag = false;
            let lower = tag_buf.trim().to_ascii_lowercase();
            let tag_name = lower
                .split_whitespace()
                .next()
                .unwrap_or("")
                .trim_end_matches('/');
            if matches!(
                tag_name,
                "br" | "/p"
                    | "/div"
                    | "/li"
                    | "/tr"
                    | "/h1"
                    | "/h2"
                    | "/h3"
                    | "/h4"
                    | "/h5"
                    | "/h6"
            ) {
                if !out.ends_with('\n') {
                    out.push('\n');
                }
            }
            continue;
        }
        if in_tag {
            tag_buf.push(ch);
        } else {
            out.push(ch);
        }
    }

    out.replace("&nbsp;", " ")
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .trim()
        .to_string()
}

pub fn plain_text_to_html(text: &str) -> String {
    let escaped = text
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;");
    format!("<div>{}</div>", escaped.replace('\n', "<br>\n"))
}

fn clean_email_addrs(addrs: &[EmailAddress]) -> Vec<Value> {
    addrs
        .iter()
        .filter_map(|a| {
            let email = a.email.as_deref()?.trim();
            if email.is_empty() {
                return None;
            }
            let mut obj = Map::new();
            if let Some(name) = a.name.as_deref().map(str::trim).filter(|n| !n.is_empty()) {
                obj.insert("name".into(), Value::String(name.to_string()));
            }
            obj.insert("email".into(), Value::String(email.to_string()));
            Some(Value::Object(obj))
        })
        .collect()
}

fn clean_message_ids(ids: &[String]) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for raw in ids {
        let trimmed = raw
            .trim()
            .trim_start_matches('<')
            .trim_end_matches('>')
            .trim();
        if !trimmed.is_empty() && seen.insert(trimmed.to_string()) {
            out.push(trimmed.to_string());
        }
    }
    out
}

#[allow(clippy::too_many_arguments)]
pub fn build_email_create_object(
    drafts_mailbox_id: &str,
    from: &[EmailAddress],
    to: &[EmailAddress],
    cc: &[EmailAddress],
    bcc: &[EmailAddress],
    subject: &str,
    html_body: Option<&str>,
    text_body: Option<&str>,
    in_reply_to: &[String],
    references: &[String],
    attachments: &[ComposeAttachment],
) -> Value {
    let raw_html = html_body.unwrap_or("").trim();
    let raw_text = text_body.unwrap_or("").trim();

    let (final_text, final_html) = match (raw_text.is_empty(), raw_html.is_empty()) {
        (true, true) => (String::new(), "<div></div>".to_string()),
        (true, false) => (html_to_plain_text(raw_html), raw_html.to_string()),
        (false, true) => (raw_text.to_string(), plain_text_to_html(raw_text)),
        (false, false) => (raw_text.to_string(), raw_html.to_string()),
    };

    let mut obj = Map::new();
    obj.insert("mailboxIds".into(), json!({ drafts_mailbox_id: true }));
    obj.insert("keywords".into(), json!({ "$draft": true, "$seen": true }));
    obj.insert("from".into(), Value::Array(clean_email_addrs(from)));

    let to_clean = clean_email_addrs(to);
    if !to_clean.is_empty() {
        obj.insert("to".into(), Value::Array(to_clean));
    }
    let cc_clean = clean_email_addrs(cc);
    if !cc_clean.is_empty() {
        obj.insert("cc".into(), Value::Array(cc_clean));
    }
    let bcc_clean = clean_email_addrs(bcc);
    if !bcc_clean.is_empty() {
        obj.insert("bcc".into(), Value::Array(bcc_clean));
    }

    obj.insert("subject".into(), Value::String(subject.to_string()));

    let irt = clean_message_ids(in_reply_to);
    if !irt.is_empty() {
        obj.insert("inReplyTo".into(), json!(irt));
    }
    let refs = clean_message_ids(references);
    if !refs.is_empty() {
        obj.insert("references".into(), json!(refs));
    }

    obj.insert(
        "textBody".into(),
        json!([{ "partId": "text", "type": "text/plain" }]),
    );
    obj.insert(
        "htmlBody".into(),
        json!([{ "partId": "html", "type": "text/html" }]),
    );
    obj.insert(
        "bodyValues".into(),
        json!({
            "text": { "value": final_text, "charset": "utf-8" },
            "html": { "value": final_html, "charset": "utf-8" }
        }),
    );

    if !attachments.is_empty() {
        let att_vals: Vec<Value> = attachments
            .iter()
            .map(|a| {
                let mime_lower = a
                    .r#type
                    .split(';')
                    .next()
                    .unwrap_or("")
                    .trim()
                    .to_ascii_lowercase();
                let is_safe_raster = matches!(
                    mime_lower.as_str(),
                    "image/png" | "image/jpeg" | "image/jpg" | "image/gif" | "image/webp"
                );
                let clean_cid = a
                    .cid
                    .as_deref()
                    .map(|c| {
                        c.trim()
                            .trim_start_matches('<')
                            .trim_end_matches('>')
                            .chars()
                            .filter(|ch| !ch.is_control() && !ch.is_whitespace())
                            .collect::<String>()
                    })
                    .filter(|c| !c.is_empty());

                if a.disposition.as_deref() == Some("inline") && is_safe_raster {
                    if let Some(cid) = clean_cid {
                        return json!({
                            "blobId": a.blob_id,
                            "type": a.r#type,
                            "name": a.name,
                            "disposition": "inline",
                            "cid": cid
                        });
                    }
                }

                json!({
                    "blobId": a.blob_id,
                    "type": a.r#type,
                    "name": a.name,
                    "disposition": "attachment"
                })
            })
            .collect();
        obj.insert("attachments".into(), Value::Array(att_vals));
    }

    Value::Object(obj)
}

pub fn build_send_method_calls(
    account_id: &str,
    drafts_mailbox_id: &str,
    sent_mailbox_id: Option<&str>,
    req: &SendMessageRequest,
    from_addrs: Vec<EmailAddress>,
) -> Vec<Value> {
    let email_obj = build_email_create_object(
        drafts_mailbox_id,
        &from_addrs,
        &req.to,
        &req.cc,
        &req.bcc,
        &req.subject,
        req.html_body.as_deref(),
        req.text_body.as_deref(),
        &req.in_reply_to,
        &req.references,
        &req.attachments,
    );

    let mut email_set_args = json!({
        "accountId": account_id,
        "create": {
            "new_msg": email_obj
        }
    });
    if let Some(old_id) = req.draft_id.as_deref().filter(|s| !s.trim().is_empty()) {
        email_set_args["destroy"] = json!([old_id]);
    }

    let mut submission_args = json!({
        "accountId": account_id,
        "create": {
            "sub0": {
                "identityId": req.identity_id,
                "emailId": "#new_msg"
            }
        }
    });

    if let Some(sent_id) = sent_mailbox_id {
        let mut update_patch = Map::new();
        update_patch.insert("keywords/$draft".into(), Value::Null);
        update_patch.insert(format!("mailboxIds/{drafts_mailbox_id}"), Value::Null);
        update_patch.insert(format!("mailboxIds/{sent_id}"), Value::Bool(true));
        submission_args["onSuccessUpdateEmail"] = json!({
            "#sub0": Value::Object(update_patch)
        });
    } else {
        submission_args["onSuccessDestroyEmail"] = json!(["#sub0"]);
    }

    vec![
        json!(["Email/set", email_set_args, "c0"]),
        json!(["EmailSubmission/set", submission_args, "c1"]),
    ]
}

pub fn build_identity_update_patch(req: &UpdateIdentityRequest) -> Value {
    let mut patch = Map::new();
    if let Some(name) = &req.name {
        patch.insert("name".into(), Value::String(name.trim().to_string()));
    }
    if let Some(reply_to) = &req.reply_to {
        let cleaned = clean_email_addrs(reply_to);
        patch.insert("replyTo".into(), Value::Array(cleaned));
    }
    if let Some(text_sig) = &req.text_signature {
        patch.insert("textSignature".into(), Value::String(text_sig.clone()));
    }
    if let Some(html_sig) = &req.html_signature {
        patch.insert("htmlSignature".into(), Value::String(html_sig.clone()));
    }
    Value::Object(patch)
}
