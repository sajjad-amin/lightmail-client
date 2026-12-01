use std::collections::HashMap;

use super::*;

#[test]
fn rewrites_public_jmap_origin_to_internal() {
    let rewritten = rewrite_url_origin(
        "https://mail.example.com/jmap/?foo=bar",
        "http://127.0.0.1:8080",
    )
    .unwrap();
    assert_eq!(rewritten, "http://127.0.0.1:8080/jmap/?foo=bar");
}

#[test]
fn rewrites_relative_jmap_url_to_internal() {
    let rewritten = rewrite_url_origin("/jmap/", "http://127.0.0.1:8080").unwrap();
    assert_eq!(rewritten, "http://127.0.0.1:8080/jmap/");
}

#[test]
fn aggregates_and_sorts_threads_chronologically() {
    let query_ids = vec!["e2".to_string(), "e3".to_string()];
    let lead_emails = vec![
        json!({ "id": "e2", "threadId": "t1" }),
        json!({ "id": "e3", "threadId": "t2" }),
    ];
    let thread_list = vec![
        json!({ "id": "t1", "emailIds": ["e1", "e2"] }),
        json!({ "id": "t2", "emailIds": ["e3"] }),
    ];
    let all_emails = vec![
        json!({
            "id": "e2",
            "threadId": "t1",
            "mailboxIds": { "inbox": true },
            "keywords": { "$flagged": true },
            "from": [{ "name": "Bob", "email": "bob@example.com" }],
            "subject": "Re: Hello",
            "preview": "Latest reply",
            "receivedAt": "2026-12-01T02:00:00Z",
            "size": 200,
            "hasAttachment": true
        }),
        json!({
            "id": "e1",
            "threadId": "t1",
            "mailboxIds": { "inbox": true },
            "keywords": { "$seen": true },
            "from": [{ "name": "Alice", "email": "alice@example.com" }],
            "subject": "Hello",
            "preview": "Initial",
            "receivedAt": "2026-12-01T01:00:00Z",
            "size": 100,
            "hasAttachment": false
        }),
        json!({
            "id": "e3",
            "threadId": "t2",
            "mailboxIds": { "inbox": true },
            "keywords": { "$seen": true },
            "from": [{ "name": "Carol", "email": "carol@example.com" }],
            "subject": "Standalone",
            "preview": "Hi",
            "receivedAt": "2026-12-01T00:30:00Z",
            "size": 50,
            "hasAttachment": false
        }),
    ];

    let threads = aggregate_threads(&query_ids, &lead_emails, &thread_list, &all_emails);
    assert_eq!(threads.len(), 2);
    assert_eq!(threads[0].thread_id, "t1");
    assert_eq!(threads[0].message_count, 2);
    assert_eq!(threads[0].unread_count, 1);
    assert!(threads[0].is_starred);
    assert!(threads[0].has_attachment);
    assert_eq!(threads[0].total_size, 300);
    assert_eq!(threads[0].snippet, "Latest reply");
    assert_eq!(threads[0].subject, "Hello");
    assert_eq!(threads[0].participants.len(), 2);
}

#[test]
fn blob_security_headers_never_inline_svg_or_html() {
    let (ct_svg, cd_svg) =
        build_blob_security_headers(Some("image/svg+xml"), Some("evil.svg"), true);
    assert_eq!(ct_svg, "application/octet-stream");
    assert!(cd_svg.starts_with("attachment;"));

    let (ct_html, cd_html) =
        build_blob_security_headers(Some("text/html"), Some("page.html"), true);
    assert_eq!(ct_html, "application/octet-stream");
    assert!(cd_html.starts_with("attachment;"));

    let (ct_pdf, cd_pdf) =
        build_blob_security_headers(Some("application/pdf"), Some("doc.pdf"), true);
    assert_eq!(ct_pdf, "application/pdf");
    assert!(cd_pdf.starts_with("attachment;"));

    let (ct_png, cd_png) = build_blob_security_headers(Some("image/png"), Some("logo.png"), true);
    assert_eq!(ct_png, "image/png");
    assert!(cd_png.starts_with("inline;"));

    let (_, cd_inj) = build_blob_security_headers(
        Some("application/octet-stream"),
        Some("evil\r\nX-Injected: 1;\x07name.txt"),
        false,
    );
    assert!(!cd_inj.contains('\r'));
    assert!(!cd_inj.contains('\n'));
    assert_eq!(
        cd_inj,
        "attachment; filename=\"evil__X-Injected: 1__name.txt\""
    );
}

#[test]
fn email_patch_builders_produce_expected_jmap_patches() {
    let mailboxes = vec![
        MailboxItem {
            id: "mb-inbox".into(),
            name: "Inbox".into(),
            role: Some("inbox".into()),
            parent_id: None,
            sort_order: 0,
            total_emails: 0,
            unread_emails: 0,
            total_threads: 0,
            unread_threads: 0,
        },
        MailboxItem {
            id: "mb-archive".into(),
            name: "Archive".into(),
            role: Some("archive".into()),
            parent_id: None,
            sort_order: 1,
            total_emails: 0,
            unread_emails: 0,
            total_threads: 0,
            unread_threads: 0,
        },
        MailboxItem {
            id: "mb-trash".into(),
            name: "Trash".into(),
            role: Some("trash".into()),
            parent_id: None,
            sort_order: 2,
            total_emails: 0,
            unread_emails: 0,
            total_threads: 0,
            unread_threads: 0,
        },
    ];

    assert_eq!(
        build_email_patch("mark_read", &mailboxes, None).unwrap(),
        json!({ "keywords/$seen": true })
    );
    assert_eq!(
        build_email_patch("mark_unread", &mailboxes, None).unwrap(),
        json!({ "keywords/$seen": null })
    );
    assert_eq!(
        build_email_patch("archive", &mailboxes, None).unwrap(),
        json!({ "mailboxIds/mb-inbox": null, "mailboxIds/mb-archive": true })
    );
    assert_eq!(
        build_email_patch("trash", &mailboxes, None).unwrap(),
        json!({ "mailboxIds": { "mb-trash": true } })
    );
}

#[test]
fn atomic_send_payload_moves_from_drafts_to_sent_and_destroys_old_draft() {
    let req = SendMessageRequest {
        draft_id: Some("draft-old-1".into()),
        identity_id: "id-1".into(),
        from: vec![EmailAddress {
            name: Some("Alice".into()),
            email: Some("alice@example.com".into()),
        }],
        to: vec![EmailAddress {
            name: Some("Bob".into()),
            email: Some("bob@example.com".into()),
        }],
        cc: vec![],
        bcc: vec![],
        subject: "Re: Project".into(),
        html_body: Some("<p>Hello <b>Bob</b></p>".into()),
        text_body: None,
        in_reply_to: vec!["msg-1@example.com".into()],
        references: vec!["msg-0@example.com".into(), "<msg-1@example.com>".into()],
        attachments: vec![ComposeAttachment {
            blob_id: "blob-99".into(),
            name: "spec.pdf".into(),
            r#type: "application/pdf".into(),
            size: 1024,
            cid: None,
            disposition: None,
        }],
    };

    let calls = build_send_method_calls(
        "acc-1",
        "mb-drafts",
        Some("mb-sent"),
        &req,
        req.from.clone(),
    );
    assert_eq!(calls.len(), 2);

    let c0 = calls[0].as_array().unwrap();
    assert_eq!(c0[0], "Email/set");
    assert_eq!(c0[1]["destroy"], json!(["draft-old-1"]));
    let new_msg = &c0[1]["create"]["new_msg"];
    assert_eq!(new_msg["mailboxIds"], json!({ "mb-drafts": true }));
    assert_eq!(
        new_msg["keywords"],
        json!({ "$draft": true, "$seen": true })
    );
    assert_eq!(new_msg["inReplyTo"], json!(["msg-1@example.com"]));
    assert_eq!(
        new_msg["references"],
        json!(["msg-0@example.com", "msg-1@example.com"])
    );
    assert_eq!(new_msg["bodyValues"]["text"]["value"], "Hello Bob");
    assert_eq!(new_msg["attachments"][0]["blobId"], "blob-99");

    let c1 = calls[1].as_array().unwrap();
    assert_eq!(c1[0], "EmailSubmission/set");
    assert_eq!(c1[1]["create"]["sub0"]["identityId"], "id-1");
    assert_eq!(c1[1]["create"]["sub0"]["emailId"], "#new_msg");
    assert_eq!(
        c1[1]["onSuccessUpdateEmail"]["#sub0"],
        json!({
            "keywords/$draft": null,
            "mailboxIds/mb-drafts": null,
            "mailboxIds/mb-sent": true
        })
    );
}

#[test]
fn effective_max_upload_honors_smaller_of_config_and_session() {
    let mut caps = HashMap::new();
    caps.insert(
        JMAP_CORE.to_string(),
        json!({ "maxSizeUpload": 10 * 1024 * 1024 }),
    );
    let session = JmapSession {
        capabilities: caps,
        accounts: HashMap::new(),
        primary_accounts: HashMap::new(),
        username: "alice@example.com".into(),
        api_url: "http://127.0.0.1:8080/jmap/".into(),
        download_url: "".into(),
        upload_url: "".into(),
        event_source_url: "".into(),
    };

    // Config 25 MB, session 10 MB -> 10 MB
    assert_eq!(
        compute_effective_max_upload_bytes(25, &session),
        10 * 1024 * 1024
    );
    // Config 5 MB, session 10 MB -> 5 MB
    assert_eq!(
        compute_effective_max_upload_bytes(5, &session),
        5 * 1024 * 1024
    );
}

#[test]
fn inline_cid_attachments_only_allow_safe_raster_images() {
    let attachments = vec![
        ComposeAttachment {
            blob_id: "b-png".into(),
            name: "shot.png".into(),
            r#type: "image/png".into(),
            size: 512,
            cid: Some("<img_1@inline>".into()),
            disposition: Some("inline".into()),
        },
        ComposeAttachment {
            blob_id: "b-svg".into(),
            name: "vector.svg".into(),
            r#type: "image/svg+xml".into(),
            size: 256,
            cid: Some("img_2@inline".into()),
            disposition: Some("inline".into()),
        },
        ComposeAttachment {
            blob_id: "b-pdf".into(),
            name: "doc.pdf".into(),
            r#type: "application/pdf".into(),
            size: 1024,
            cid: None,
            disposition: None,
        },
    ];

    let obj = build_email_create_object(
        "mb-drafts",
        &[EmailAddress {
            name: None,
            email: Some("alice@example.com".into()),
        }],
        &[],
        &[],
        &[],
        "Test",
        Some("<p><img src=\"cid:img_1@inline\"></p>"),
        None,
        &[],
        &[],
        &attachments,
    );

    let atts = obj["attachments"].as_array().unwrap();
    assert_eq!(atts.len(), 3);

    assert_eq!(atts[0]["disposition"], "inline");
    assert_eq!(atts[0]["cid"], "img_1@inline");

    assert_eq!(atts[1]["disposition"], "attachment");
    assert!(atts[1].get("cid").is_none());

    assert_eq!(atts[2]["disposition"], "attachment");
    assert!(atts[2].get("cid").is_none());
}

#[test]
fn identity_null_fields_deserialize_and_update_patch_serializes() {
    let raw = json!([{
        "id": "id-1",
        "name": null,
        "email": "user@example.com",
        "replyTo": null,
        "bcc": null,
        "textSignature": null,
        "htmlSignature": null,
        "mayDelete": null
    }]);
    let list: Vec<IdentityItem> = serde_json::from_value(raw).unwrap();
    assert_eq!(list.len(), 1);
    assert_eq!(list[0].email, "user@example.com");
    assert_eq!(list[0].name, "");
    assert!(list[0].reply_to.is_empty());

    let patch = build_identity_update_patch(&UpdateIdentityRequest {
        name: Some("  Alice Smith ".into()),
        reply_to: Some(vec![EmailAddress {
            name: None,
            email: Some("reply@example.com".into()),
        }]),
        text_signature: Some("-- \nAlice".into()),
        html_signature: Some("<p>Alice</p>".into()),
    });
    assert_eq!(patch["name"], "Alice Smith");
    assert_eq!(patch["replyTo"][0]["email"], "reply@example.com");
    assert_eq!(patch["htmlSignature"], "<p>Alice</p>");
}

#[test]
fn mailbox_crud_and_multilabel_patches_build_expected_jmap_payloads() {
    let create_args = build_mailbox_create_args("acc-1", "Projects", Some("mb-parent"));
    assert_eq!(create_args["create"]["new_mb"]["name"], "Projects");
    assert_eq!(create_args["create"]["new_mb"]["parentId"], "mb-parent");

    let rename_args = build_mailbox_rename_args("acc-1", "mb-1", "Renamed");
    assert_eq!(rename_args["update"]["mb-1"]["name"], "Renamed");

    let delete_args = build_mailbox_delete_args("acc-1", "mb-1");
    assert_eq!(delete_args["destroy"], json!(["mb-1"]));
    assert_eq!(delete_args["onDestroyRemoveEmails"], false);

    assert_eq!(
        build_email_patch("add_mailbox", &[], Some("mb-label")).unwrap(),
        json!({ "mailboxIds/mb-label": true })
    );
    assert_eq!(
        build_email_patch("remove_mailbox", &[], Some("mb-label")).unwrap(),
        json!({ "mailboxIds/mb-label": null })
    );
}

#[test]
fn create_mailbox_parses_minimal_stalwart_response_with_nulls() {
    let responses = vec![
        json!(["Mailbox/set", { "created": { "new_mb": { "id": "m-42" } } }, "mc0"]),
        json!(["Mailbox/get", { "list": [{ "id": "m-42", "name": "Projects", "role": null, "parentId": null, "sortOrder": null, "totalEmails": null, "unreadEmails": null, "totalThreads": null, "unreadThreads": null }] }, "mg0"]),
    ];
    let req = CreateMailboxRequest {
        name: "Projects".into(),
        parent_id: None,
    };
    let mb = parse_created_mailbox_response(&responses, &req).unwrap();
    assert_eq!(mb.id, "m-42");
    assert_eq!(mb.name, "Projects");

    // Also works if Mailbox/get list is empty and only Mailbox/set created id is present
    let minimal_only =
        vec![json!(["Mailbox/set", { "created": { "new_mb": { "id": "m-99" } } }, "mc0"])];
    let mb2 = parse_created_mailbox_response(&minimal_only, &req).unwrap();
    assert_eq!(mb2.id, "m-99");
    assert_eq!(mb2.name, "Projects");
}

#[test]
fn security_info_parses_spf_dkim_dmarc_tls_and_domains() {
    let msg = json!({
        "header:Authentication-Results:asText": "mx.example.com; spf=pass smtp.mailfrom=bounce@sender.example; dkim=pass header.d=sender.example; dmarc=pass header.from=sender.example",
        "header:Return-Path:asText": "<bounce@sender.example>",
        "header:Received:all": [
            "from mail.sender.example (ESMTPS TLSv1.3) by mx.example.com; Mon, 01 Dec 2026 00:00:00 +0000"
        ],
        "header:X-Mailer:asText": "LightMail 0.1"
    });

    let info = parse_security_info(&msg);
    assert_eq!(info.spf, "pass");
    assert_eq!(info.dkim, "pass");
    assert_eq!(info.dmarc, "pass");
    assert!(info.tls_encrypted);
    assert_eq!(info.mailed_by.as_deref(), Some("sender.example"));
    assert_eq!(info.signed_by.as_deref(), Some("sender.example"));
    assert_eq!(info.return_path.as_deref(), Some("bounce@sender.example"));
    assert_eq!(info.mailer.as_deref(), Some("LightMail 0.1"));
    assert_eq!(info.received_hops.len(), 1);
}

#[test]
fn thread_message_handles_null_ids_and_reply_html_stays_unescaped() {
    let raw_msg = json!({
        "id": "e-1",
        "blobId": "b-1",
        "threadId": "t-1",
        "messageId": null,
        "inReplyTo": null,
        "references": null,
        "subject": "Test"
    });
    let parsed = parse_thread_message(&raw_msg);
    assert!(parsed.message_id.is_empty());
    assert!(parsed.in_reply_to.is_empty());
    assert!(parsed.references.is_empty());

    let quote_html = r#"<p>My reply</p><br><div class="gmail_quote"><div dir="ltr" class="gmail_attr">On Mon, Alice wrote:<br></div><blockquote class="gmail_quote">Hi</blockquote></div>"#;
    let email_obj = build_email_create_object(
        "mb-drafts",
        &[EmailAddress {
            name: None,
            email: Some("me@example.com".into()),
        }],
        &[EmailAddress {
            name: None,
            email: Some("alice@example.com".into()),
        }],
        &[],
        &[],
        "Re: Test",
        Some(quote_html),
        None,
        &["<parent@example.com>".into()],
        &["<root@example.com>".into(), "parent@example.com".into()],
        &[],
    );

    assert_eq!(email_obj["inReplyTo"], json!(["parent@example.com"]));
    assert_eq!(
        email_obj["references"],
        json!(["root@example.com", "parent@example.com"])
    );
    let html_val = email_obj["bodyValues"]["html"]["value"].as_str().unwrap();
    assert!(html_val.contains("<div class=\"gmail_quote\">"));
    assert!(!html_val.contains("&lt;div"));
    assert!(
        email_obj["bodyValues"]["text"]["value"]
            .as_str()
            .unwrap()
            .contains("My reply")
    );
}

#[test]
fn thread_filter_supports_advanced_gmail_operators_and_all_mail_scope() {
    let params = ThreadQueryParams {
        mailbox_id: Some("mb-inbox".into()),
        query: Some("invoice".into()),
        from: Some("alice@example.com".into()),
        to: Some("bob@example.com".into()),
        subject: Some("Monthly".into()),
        before: Some("2026-11-30".into()),
        after: Some("2026-11-01".into()),
        unread_only: false,
        read_only: false,
        starred_only: true,
        has_attachment: true,
        min_size: Some(5_242_880),
        max_size: Some(10_485_760),
        scope: Some("all".into()),
        exclude_mailbox_ids: vec!["mb-trash".into(), "mb-junk".into()],
        position: 0,
        limit: 30,
    };

    let filter = build_thread_filter(&params);
    assert_eq!(filter["operator"], "AND");
    let conds = filter["conditions"].as_array().unwrap();
    assert!(conds.contains(&json!({ "inMailboxOtherThan": ["mb-trash", "mb-junk"] })));
    assert!(!conds.iter().any(|c| c.get("inMailbox").is_some()));
    assert!(conds.contains(&json!({ "text": "invoice" })));
    assert!(conds.contains(&json!({ "from": "alice@example.com" })));
    assert!(conds.contains(&json!({ "to": "bob@example.com" })));
    assert!(conds.contains(&json!({ "subject": "Monthly" })));
    assert!(conds.contains(&json!({ "after": "2026-11-01T00:00:00Z" })));
    assert!(conds.contains(&json!({ "before": "2026-11-30T23:59:59Z" })));
    assert!(conds.contains(&json!({ "hasKeyword": "$flagged" })));
    assert!(conds.contains(&json!({ "hasAttachment": true })));
    assert!(conds.contains(&json!({ "minSize": 5_242_880 })));
    assert!(conds.contains(&json!({ "maxSize": 10_485_760 })));
}

#[test]
fn build_reorder_mailboxes_patch_emits_sequential_sort_order() {
    let patch =
        build_reorder_mailboxes_patch("acc-1", &["mb-a".into(), "mb-b".into(), "mb-c".into()]);
    assert_eq!(patch["accountId"], "acc-1");
    assert_eq!(patch["update"]["mb-a"]["sortOrder"], 100);
    assert_eq!(patch["update"]["mb-b"]["sortOrder"], 110);
    assert_eq!(patch["update"]["mb-c"]["sortOrder"], 120);
}

#[test]
fn archive_patch_matches_archive_by_role_or_name() {
    let mailboxes = vec![
        MailboxItem {
            id: "mb-inbox".into(),
            name: "Inbox".into(),
            role: Some("inbox".into()),
            parent_id: None,
            sort_order: 1,
            total_emails: 0,
            unread_emails: 0,
            total_threads: 0,
            unread_threads: 0,
        },
        MailboxItem {
            id: "mb-arch".into(),
            name: "Archive".into(),
            role: None,
            parent_id: None,
            sort_order: 100,
            total_emails: 0,
            unread_emails: 0,
            total_threads: 0,
            unread_threads: 0,
        },
    ];

    let patch = build_email_patch("archive", &mailboxes, None).unwrap();
    assert_eq!(
        patch,
        json!({
            "mailboxIds/mb-inbox": null,
            "mailboxIds/mb-arch": true
        })
    );
}
