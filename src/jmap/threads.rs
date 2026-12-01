use std::collections::{HashMap, HashSet};

use serde_json::{Map, Value, json};

use crate::error::AppError;

use super::{
    AttachmentPart, EmailAddress, JMAP_CORE, JMAP_MAIL, JmapClient, MessageSecurityInfo,
    ThreadDetailResponse, ThreadMessage, ThreadQueryParams, ThreadSummary, ThreadsPageResponse,
    extract_method_responses, iter_method_responses,
};

impl JmapClient {
    pub async fn fetch_threads(
        &self,
        email: &str,
        password: &str,
        params: &ThreadQueryParams,
    ) -> Result<ThreadsPageResponse, AppError> {
        let session = self.fetch_session(email, password).await?;
        let account_id = session
            .primary_accounts
            .get(JMAP_MAIL)
            .cloned()
            .ok_or(AppError::InvalidCredentials)?;

        let limit = params.limit.clamp(1, 100);
        let mut effective_params = params.clone();
        if effective_params.scope.as_deref() == Some("all")
            && effective_params.exclude_mailbox_ids.is_empty()
        {
            if let Ok(mb_resp) = self
                .call_jmap(
                    &session.api_url,
                    email,
                    password,
                    vec![JMAP_CORE, JMAP_MAIL],
                    vec![json!([
                        "Mailbox/get",
                        {
                            "accountId": account_id,
                            "properties": ["id", "role"]
                        },
                        "mb0"
                    ])],
                )
                .await
            {
                if let Ok(responses) = extract_method_responses(&mb_resp) {
                    for (method_name, result_obj, call_id) in iter_method_responses(responses) {
                        if method_name == "Mailbox/get" && call_id == "mb0" {
                            if let Some(list) = result_obj.get("list").and_then(|v| v.as_array()) {
                                effective_params.exclude_mailbox_ids = list
                                    .iter()
                                    .filter_map(|m| {
                                        let role = m.get("role").and_then(|r| r.as_str());
                                        if matches!(role, Some("trash") | Some("junk")) {
                                            m.get("id").and_then(|i| i.as_str()).map(String::from)
                                        } else {
                                            None
                                        }
                                    })
                                    .collect();
                            }
                        }
                    }
                }
            }
        }
        let filter = build_thread_filter(&effective_params);

        let calls = vec![
            json!([
                "Email/query",
                {
                    "accountId": account_id,
                    "filter": filter,
                    "sort": [{ "property": "receivedAt", "isAscending": false }],
                    "collapseThreads": true,
                    "position": params.position,
                    "limit": limit,
                    "calculateTotal": true
                },
                "c0"
            ]),
            json!([
                "Email/get",
                {
                    "accountId": account_id,
                    "#ids": {
                        "resultOf": "c0",
                        "name": "Email/query",
                        "path": "/ids"
                    },
                    "properties": ["id", "threadId"]
                },
                "c1"
            ]),
            json!([
                "Thread/get",
                {
                    "accountId": account_id,
                    "#ids": {
                        "resultOf": "c1",
                        "name": "Email/get",
                        "path": "/list/*/threadId"
                    }
                },
                "c2"
            ]),
            json!([
                "Email/get",
                {
                    "accountId": account_id,
                    "#ids": {
                        "resultOf": "c2",
                        "name": "Thread/get",
                        "path": "/list/*/emailIds"
                    },
                    "properties": [
                        "id",
                        "threadId",
                        "mailboxIds",
                        "keywords",
                        "from",
                        "to",
                        "subject",
                        "preview",
                        "receivedAt",
                        "size",
                        "hasAttachment"
                    ]
                },
                "c3"
            ]),
        ];

        let response = self
            .call_jmap(
                &session.api_url,
                email,
                password,
                vec![JMAP_CORE, JMAP_MAIL],
                calls,
            )
            .await?;

        let method_responses = extract_method_responses(&response)?;

        let mut total: u64 = 0;
        let mut query_ids: Vec<String> = Vec::new();
        let mut lead_emails: Vec<Value> = Vec::new();
        let mut thread_list: Vec<Value> = Vec::new();
        let mut all_emails: Vec<Value> = Vec::new();

        for (method_name, result_obj, call_id) in iter_method_responses(method_responses) {
            match (method_name, call_id) {
                ("Email/query", "c0") => {
                    total = result_obj
                        .get("total")
                        .and_then(|v| v.as_u64())
                        .unwrap_or(0);
                    if let Some(ids) = result_obj.get("ids").and_then(|v| v.as_array()) {
                        query_ids = ids
                            .iter()
                            .filter_map(|v| v.as_str().map(String::from))
                            .collect();
                    }
                }
                ("Email/get", "c1") => {
                    if let Some(list) = result_obj.get("list").and_then(|v| v.as_array()) {
                        lead_emails = list.clone();
                    }
                }
                ("Thread/get", "c2") => {
                    if let Some(list) = result_obj.get("list").and_then(|v| v.as_array()) {
                        thread_list = list.clone();
                    }
                }
                ("Email/get", "c3") => {
                    if let Some(list) = result_obj.get("list").and_then(|v| v.as_array()) {
                        all_emails = list.clone();
                    }
                }
                _ => {}
            }
        }

        let threads = aggregate_threads(&query_ids, &lead_emails, &thread_list, &all_emails);
        let returned_count = threads.len() as u64;
        let has_more = (params.position as u64 + returned_count) < total;

        Ok(ThreadsPageResponse {
            threads,
            total,
            position: params.position,
            limit,
            has_more,
        })
    }

    pub async fn fetch_thread_detail(
        &self,
        email: &str,
        password: &str,
        thread_id: &str,
    ) -> Result<ThreadDetailResponse, AppError> {
        let session = self.fetch_session(email, password).await?;
        let account_id = session
            .primary_accounts
            .get(JMAP_MAIL)
            .cloned()
            .ok_or(AppError::InvalidCredentials)?;

        let calls = vec![
            json!([
                "Thread/get",
                {
                    "accountId": account_id,
                    "ids": [thread_id]
                },
                "c0"
            ]),
            json!([
                "Email/get",
                {
                    "accountId": account_id,
                    "#ids": {
                        "resultOf": "c0",
                        "name": "Thread/get",
                        "path": "/list/*/emailIds"
                    },
                    "properties": [
                        "id",
                        "blobId",
                        "threadId",
                        "mailboxIds",
                        "keywords",
                        "size",
                        "receivedAt",
                        "sentAt",
                        "messageId",
                        "inReplyTo",
                        "references",
                        "from",
                        "to",
                        "cc",
                        "replyTo",
                        "subject",
                        "preview",
                        "hasAttachment",
                        "textBody",
                        "htmlBody",
                        "attachments",
                        "bodyValues",
                        "header:Authentication-Results:asText",
                        "header:Received-SPF:asText",
                        "header:DKIM-Signature:asText",
                        "header:Return-Path:asText",
                        "header:Received:all",
                        "header:X-Mailer:asText",
                        "header:User-Agent:asText"
                    ],
                    "fetchAllBodyValues": true,
                    "maxBodyValueBytes": 524288
                },
                "c1"
            ]),
        ];

        let response = self
            .call_jmap(
                &session.api_url,
                email,
                password,
                vec![JMAP_CORE, JMAP_MAIL],
                calls,
            )
            .await?;

        let method_responses = extract_method_responses(&response)?;

        let mut thread_found = false;
        let mut raw_emails: Vec<Value> = Vec::new();

        for (method_name, result_obj, call_id) in iter_method_responses(method_responses) {
            if method_name == "Thread/get" && call_id == "c0" {
                if let Some(list) = result_obj.get("list").and_then(|v| v.as_array()) {
                    thread_found = !list.is_empty();
                }
            } else if method_name == "Email/get" && call_id == "c1" {
                if let Some(list) = result_obj.get("list").and_then(|v| v.as_array()) {
                    raw_emails = list.clone();
                }
            }
        }

        if !thread_found || raw_emails.is_empty() {
            return Err(AppError::NotFound(format!(
                "Thread '{thread_id}' not found"
            )));
        }

        let mut messages: Vec<ThreadMessage> =
            raw_emails.iter().map(parse_thread_message).collect();
        messages.sort_by(|a, b| a.received_at.cmp(&b.received_at));

        let subject = messages
            .first()
            .map(|m| m.subject.clone())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "(no subject)".to_string());

        let mut mailbox_set = HashSet::new();
        for msg in &messages {
            for (mb_id, present) in &msg.mailbox_ids {
                if *present {
                    mailbox_set.insert(mb_id.clone());
                }
            }
        }
        let mailbox_ids: Vec<String> = mailbox_set.into_iter().collect();

        Ok(ThreadDetailResponse {
            thread_id: thread_id.to_string(),
            subject,
            mailbox_ids,
            messages,
        })
    }

    pub async fn fetch_message_blob_meta(
        &self,
        email: &str,
        password: &str,
        email_id: &str,
    ) -> Result<(String, String), AppError> {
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
                    "Email/get",
                    {
                        "accountId": account_id,
                        "ids": [email_id],
                        "properties": ["id", "blobId", "subject"]
                    },
                    "e0"
                ])],
            )
            .await?;

        let method_responses = extract_method_responses(&response)?;
        for (method_name, result_obj, call_id) in iter_method_responses(method_responses) {
            if method_name == "Email/get" && call_id == "e0" {
                if let Some(first) = result_obj
                    .get("list")
                    .and_then(|v| v.as_array())
                    .and_then(|a| a.first())
                {
                    if let Some(blob_id) = first.get("blobId").and_then(|v| v.as_str()) {
                        let subject = first
                            .get("subject")
                            .and_then(|v| v.as_str())
                            .unwrap_or("message")
                            .to_string();
                        return Ok((blob_id.to_string(), subject));
                    }
                }
            }
        }

        Err(AppError::NotFound(format!(
            "Message '{email_id}' not found"
        )))
    }
}

fn normalize_jmap_date(raw: &str, end_of_day: bool) -> String {
    let trimmed = raw.trim();
    if trimmed.contains('T') {
        trimmed.to_string()
    } else if end_of_day {
        format!("{trimmed}T23:59:59Z")
    } else {
        format!("{trimmed}T00:00:00Z")
    }
}

pub fn build_thread_filter(params: &ThreadQueryParams) -> Value {
    let mut conditions: Vec<Value> = Vec::new();

    if params.scope.as_deref() == Some("all") {
        if !params.exclude_mailbox_ids.is_empty() {
            conditions.push(json!({ "inMailboxOtherThan": params.exclude_mailbox_ids }));
        }
    } else if let Some(mb) = params.mailbox_id.as_deref().filter(|s| !s.is_empty()) {
        conditions.push(json!({ "inMailbox": mb }));
    }

    if let Some(q) = params
        .query
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        conditions.push(json!({ "text": q }));
    }
    if let Some(from) = params
        .from
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        conditions.push(json!({ "from": from }));
    }
    if let Some(to) = params
        .to
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        conditions.push(json!({ "to": to }));
    }
    if let Some(subject) = params
        .subject
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        conditions.push(json!({ "subject": subject }));
    }
    if let Some(after) = params
        .after
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        conditions.push(json!({ "after": normalize_jmap_date(after, false) }));
    }
    if let Some(before) = params
        .before
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        conditions.push(json!({ "before": normalize_jmap_date(before, true) }));
    }
    if params.unread_only {
        conditions.push(json!({ "notKeyword": "$seen" }));
    } else if params.read_only {
        conditions.push(json!({ "hasKeyword": "$seen" }));
    }
    if params.starred_only {
        conditions.push(json!({ "hasKeyword": "$flagged" }));
    }
    if params.has_attachment {
        conditions.push(json!({ "hasAttachment": true }));
    }
    if let Some(min_size) = params.min_size.filter(|s| *s > 0) {
        conditions.push(json!({ "minSize": min_size }));
    }
    if let Some(max_size) = params.max_size.filter(|s| *s > 0) {
        conditions.push(json!({ "maxSize": max_size }));
    }

    match conditions.len() {
        0 => json!({}),
        1 => conditions.into_iter().next().unwrap(),
        _ => json!({ "operator": "AND", "conditions": conditions }),
    }
}

pub fn aggregate_threads(
    query_ids: &[String],
    lead_emails: &[Value],
    thread_list: &[Value],
    all_emails: &[Value],
) -> Vec<ThreadSummary> {
    let mut email_to_thread: HashMap<&str, &str> = HashMap::new();
    for item in lead_emails {
        if let (Some(eid), Some(tid)) = (
            item.get("id").and_then(|v| v.as_str()),
            item.get("threadId").and_then(|v| v.as_str()),
        ) {
            email_to_thread.insert(eid, tid);
        }
    }

    let mut thread_email_ids: HashMap<&str, Vec<String>> = HashMap::new();
    for th in thread_list {
        if let (Some(tid), Some(eids)) = (
            th.get("id").and_then(|v| v.as_str()),
            th.get("emailIds").and_then(|v| v.as_array()),
        ) {
            let list = eids
                .iter()
                .filter_map(|v| v.as_str().map(String::from))
                .collect();
            thread_email_ids.insert(tid, list);
        }
    }

    let mut email_map: HashMap<&str, &Value> = HashMap::new();
    for em in all_emails {
        if let Some(eid) = em.get("id").and_then(|v| v.as_str()) {
            email_map.insert(eid, em);
        }
    }

    let mut seen_threads = HashSet::new();
    let mut out = Vec::new();

    for lead_id in query_ids {
        let Some(&thread_id) = email_to_thread.get(lead_id.as_str()) else {
            continue;
        };
        if !seen_threads.insert(thread_id) {
            continue;
        }

        let Some(eids) = thread_email_ids.get(thread_id) else {
            continue;
        };

        let mut msgs: Vec<&Value> = eids
            .iter()
            .filter_map(|id| email_map.get(id.as_str()).copied())
            .collect();

        if msgs.is_empty() {
            continue;
        }

        // Sort chronologically ascending inside thread
        msgs.sort_by(|a, b| {
            let ra = a.get("receivedAt").and_then(|v| v.as_str()).unwrap_or("");
            let rb = b.get("receivedAt").and_then(|v| v.as_str()).unwrap_or("");
            ra.cmp(rb)
        });

        let first = msgs.first().unwrap();
        let latest = msgs.last().unwrap();

        let subject = first
            .get("subject")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .unwrap_or("(no subject)")
            .to_string();

        let snippet = latest
            .get("preview")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();

        let latest_received_at = latest
            .get("receivedAt")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();

        let mut participants: Vec<EmailAddress> = Vec::new();
        let mut seen_emails = HashSet::new();
        let mut unread_count = 0usize;
        let mut is_starred = false;
        let mut has_attachment = false;
        let mut total_size = 0u64;
        let mut mailbox_set = HashSet::new();

        for m in &msgs {
            if let Some(from_arr) = m.get("from").and_then(|v| v.as_array()) {
                for f in from_arr {
                    if let Ok(addr) = serde_json::from_value::<EmailAddress>(f.clone()) {
                        let key = addr.email.as_deref().unwrap_or("").to_lowercase();
                        if !key.is_empty() && seen_emails.insert(key) {
                            participants.push(addr);
                        }
                    }
                }
            }

            let keywords = m.get("keywords").and_then(|v| v.as_object());
            let is_seen = keywords
                .and_then(|k| k.get("$seen"))
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            if !is_seen {
                unread_count += 1;
            }
            if keywords
                .and_then(|k| k.get("$flagged"))
                .and_then(|v| v.as_bool())
                .unwrap_or(false)
            {
                is_starred = true;
            }

            if m.get("hasAttachment")
                .and_then(|v| v.as_bool())
                .unwrap_or(false)
            {
                has_attachment = true;
            }

            total_size += m.get("size").and_then(|v| v.as_u64()).unwrap_or(0);

            if let Some(mb_obj) = m.get("mailboxIds").and_then(|v| v.as_object()) {
                for (mb_id, present) in mb_obj {
                    if present.as_bool() == Some(true) {
                        mailbox_set.insert(mb_id.clone());
                    }
                }
            }
        }

        out.push(ThreadSummary {
            thread_id: thread_id.to_string(),
            subject,
            participants,
            snippet,
            latest_received_at,
            message_count: msgs.len(),
            unread_count,
            is_starred,
            has_attachment,
            total_size,
            email_ids: eids.clone(),
            mailbox_ids: mailbox_set.into_iter().collect(),
        });
    }

    out
}

pub(super) fn parse_thread_message(v: &Value) -> ThreadMessage {
    let id = str_field(v, "id");
    let blob_id = str_field(v, "blobId");
    let thread_id = str_field(v, "threadId");
    let size = v.get("size").and_then(|x| x.as_u64()).unwrap_or(0);
    let received_at = str_field(v, "receivedAt");
    let sent_at = v.get("sentAt").and_then(|x| x.as_str()).map(String::from);
    let subject = str_field(v, "subject");
    let preview = str_field(v, "preview");
    let has_attachment = v
        .get("hasAttachment")
        .and_then(|x| x.as_bool())
        .unwrap_or(false);

    let mailbox_ids: HashMap<String, bool> = v
        .get("mailboxIds")
        .and_then(|x| serde_json::from_value(x.clone()).ok())
        .unwrap_or_default();

    let keywords: HashMap<String, bool> = v
        .get("keywords")
        .and_then(|x| serde_json::from_value(x.clone()).ok())
        .unwrap_or_default();

    let message_id = string_array(v, "messageId");
    let in_reply_to = string_array(v, "inReplyTo");
    let references = string_array(v, "references");

    let from = addr_array(v, "from");
    let to = addr_array(v, "to");
    let cc = addr_array(v, "cc");
    let reply_to = addr_array(v, "replyTo");

    let body_values = v.get("bodyValues").and_then(|x| x.as_object());

    let text_body = extract_body_from_parts(v.get("textBody"), body_values);
    let html_body = extract_body_from_parts(v.get("htmlBody"), body_values);

    let mut inline_parts = Vec::new();
    let mut attachments = Vec::new();
    if let Some(att_arr) = v.get("attachments").and_then(|x| x.as_array()) {
        for part in att_arr {
            let Some(part_blob_id) = part.get("blobId").and_then(|x| x.as_str()) else {
                continue;
            };
            let part_obj = AttachmentPart {
                blob_id: part_blob_id.to_string(),
                name: part
                    .get("name")
                    .and_then(|x| x.as_str())
                    .filter(|s| !s.is_empty())
                    .unwrap_or("attachment")
                    .to_string(),
                r#type: part
                    .get("type")
                    .and_then(|x| x.as_str())
                    .unwrap_or("application/octet-stream")
                    .to_string(),
                size: part.get("size").and_then(|x| x.as_u64()).unwrap_or(0),
                cid: part.get("cid").and_then(|x| x.as_str()).map(String::from),
                disposition: part
                    .get("disposition")
                    .and_then(|x| x.as_str())
                    .map(String::from),
            };
            if part_obj.cid.is_some() && part_obj.disposition.as_deref() == Some("inline") {
                inline_parts.push(part_obj);
            } else {
                attachments.push(part_obj);
            }
        }
    }

    let security_info = parse_security_info(v);

    ThreadMessage {
        id,
        blob_id,
        thread_id,
        mailbox_ids,
        keywords,
        size,
        received_at,
        sent_at,
        message_id,
        in_reply_to,
        references,
        from,
        to,
        cc,
        reply_to,
        subject,
        preview,
        has_attachment,
        text_body,
        html_body,
        inline_parts,
        attachments,
        security_info,
    }
}

fn str_field(v: &Value, key: &str) -> String {
    v.get(key)
        .and_then(|x| x.as_str())
        .unwrap_or("")
        .to_string()
}

fn string_array(v: &Value, key: &str) -> Vec<String> {
    v.get(key)
        .and_then(|x| x.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|item| item.as_str().map(String::from))
                .collect()
        })
        .unwrap_or_default()
}

fn addr_array(v: &Value, key: &str) -> Vec<EmailAddress> {
    v.get(key)
        .and_then(|x| x.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|item| serde_json::from_value(item.clone()).ok())
                .collect()
        })
        .unwrap_or_default()
}

fn extract_body_from_parts(
    parts_val: Option<&Value>,
    body_values: Option<&Map<String, Value>>,
) -> Option<String> {
    let parts = parts_val?.as_array()?;
    let bv = body_values?;
    let mut combined = String::new();
    for part in parts {
        let Some(part_id) = part.get("partId").and_then(|x| x.as_str()) else {
            continue;
        };
        if let Some(val_str) = bv
            .get(part_id)
            .and_then(|entry| entry.get("value"))
            .and_then(|x| x.as_str())
        {
            if !combined.is_empty() {
                combined.push('\n');
            }
            combined.push_str(val_str);
        }
    }
    if combined.is_empty() {
        None
    } else {
        Some(combined)
    }
}

fn extract_auth_result_status(auth_results: &str, mechanism: &str) -> Option<String> {
    let lower = auth_results.to_ascii_lowercase();
    let needle = format!("{mechanism}=");
    let idx = lower.find(&needle)?;
    let rest = &lower[idx + needle.len()..];
    let token: String = rest
        .chars()
        .take_while(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
        .collect();
    if token.is_empty() { None } else { Some(token) }
}

fn extract_kv_domain(text: &str, key: &str) -> Option<String> {
    let lower = text.to_ascii_lowercase();
    let idx = lower.find(&key.to_ascii_lowercase())?;
    let rest = text[idx + key.len()..].trim_start();
    let val: String = rest
        .chars()
        .take_while(|c| !c.is_whitespace() && *c != ';' && *c != '>' && *c != ')')
        .collect();
    let domain = val.split('@').next_back().unwrap_or("").trim();
    if domain.is_empty() {
        None
    } else {
        Some(domain.to_string())
    }
}

pub fn parse_security_info(v: &Value) -> MessageSecurityInfo {
    let auth_results = v
        .get("header:Authentication-Results:asText")
        .and_then(|x| x.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let received_spf = v
        .get("header:Received-SPF:asText")
        .and_then(|x| x.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let dkim_sig = v
        .get("header:DKIM-Signature:asText")
        .and_then(|x| x.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let return_path = v
        .get("header:Return-Path:asText")
        .and_then(|x| x.as_str())
        .map(|s| s.trim().trim_matches(|c| c == '<' || c == '>').to_string())
        .filter(|s| !s.is_empty());

    let received_hops: Vec<String> = v
        .get("header:Received:all")
        .and_then(|x| x.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|item| item.as_str().map(|s| s.trim().to_string()))
                .filter(|s| !s.is_empty())
                .collect()
        })
        .unwrap_or_default();

    let tls_encrypted = received_hops.iter().any(|h| {
        let low = h.to_ascii_lowercase();
        low.contains("esmtps") || low.contains("smtps") || low.contains("tls")
    });

    let spf = auth_results
        .as_deref()
        .and_then(|ar| extract_auth_result_status(ar, "spf"))
        .or_else(|| {
            received_spf
                .as_deref()
                .and_then(|rs| rs.split_whitespace().next().map(|w| w.to_ascii_lowercase()))
        })
        .unwrap_or_else(|| "none".to_string());

    let dkim = auth_results
        .as_deref()
        .and_then(|ar| extract_auth_result_status(ar, "dkim"))
        .unwrap_or_else(|| {
            if dkim_sig.is_some() {
                "neutral".to_string()
            } else {
                "none".to_string()
            }
        });

    let dmarc = auth_results
        .as_deref()
        .and_then(|ar| extract_auth_result_status(ar, "dmarc"))
        .unwrap_or_else(|| "none".to_string());

    let mailed_by = auth_results
        .as_deref()
        .and_then(|ar| extract_kv_domain(ar, "smtp.mailfrom="))
        .or_else(|| {
            return_path
                .as_deref()
                .and_then(|rp| rp.split('@').nth(1))
                .map(|d| d.trim().to_string())
                .filter(|d| !d.is_empty())
        });

    let signed_by = auth_results
        .as_deref()
        .and_then(|ar| extract_kv_domain(ar, "header.d="))
        .or_else(|| {
            dkim_sig
                .as_deref()
                .and_then(|ds| extract_kv_domain(ds, "d="))
        });

    let mailer = v
        .get("header:X-Mailer:asText")
        .or_else(|| v.get("header:User-Agent:asText"))
        .and_then(|x| x.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    MessageSecurityInfo {
        return_path,
        mailed_by,
        signed_by,
        spf,
        dkim,
        dmarc,
        tls_encrypted,
        received_hops,
        authentication_results: auth_results,
        mailer,
    }
}
