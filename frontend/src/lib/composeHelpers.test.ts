import { describe, expect, it } from "vitest";
import {
  buildQuotedHtml,
  buildReplyHeaders,
  computeReplyRecipients,
  dedupeSubjectPrefix,
  filterVisibleThreadMessages,
  hydrateCidImagesForEditor,
  parseAddressString,
  serializeEditorHtmlForJmap,
} from "./composeHelpers";

describe("dedupeSubjectPrefix", () => {
  it("adds Re: or Fwd: only when not already present", () => {
    expect(dedupeSubjectPrefix("Quarterly Report", "Re:")).toBe(
      "Re: Quarterly Report"
    );
    expect(dedupeSubjectPrefix("Re: Quarterly Report", "Re:")).toBe(
      "Re: Quarterly Report"
    );
    expect(dedupeSubjectPrefix("RE: Quarterly Report", "Re:")).toBe(
      "RE: Quarterly Report"
    );
    expect(dedupeSubjectPrefix("Spec Doc", "Fwd:")).toBe("Fwd: Spec Doc");
    expect(dedupeSubjectPrefix("Fwd: Spec Doc", "Fwd:")).toBe("Fwd: Spec Doc");
    expect(dedupeSubjectPrefix("Fw: Spec Doc", "Fwd:")).toBe("Fw: Spec Doc");
  });
});

describe("computeReplyRecipients", () => {
  it("prefers replyTo over from for reply", () => {
    const res = computeReplyRecipients(
      {
        from: [{ name: "NoReply", email: "noreply@example.com" }],
        replyTo: [{ name: "Support", email: "support@example.com" }],
        to: [{ name: "Me", email: "me@example.com" }],
        cc: [{ name: "Other", email: "other@example.com" }],
      },
      ["me@example.com"],
      "reply"
    );

    expect(res.to).toEqual([{ name: "Support", email: "support@example.com" }]);
    expect(res.cc).toEqual([]);
  });

  it("excludes own addresses and deduplicates case-insensitively for replyAll", () => {
    const res = computeReplyRecipients(
      {
        from: [{ name: "Alice", email: "alice@example.com" }],
        replyTo: [],
        to: [
          { name: "Me", email: "ME@example.com" },
          { name: "Bob", email: "bob@example.com" },
        ],
        cc: [
          { name: "Bob Dup", email: "BOB@example.com" },
          { name: "Alias", email: "alias@example.com" },
          { name: "Carol", email: "carol@example.com" },
          { name: "Alice Dup", email: "ALICE@example.com" },
        ],
      },
      ["me@example.com", "alias@example.com"],
      "replyAll"
    );

    expect(res.to).toEqual([{ name: "Alice", email: "alice@example.com" }]);
    expect(res.cc).toEqual([
      { name: "Bob", email: "bob@example.com" },
      { name: "Carol", email: "carol@example.com" },
    ]);
  });
});

describe("buildReplyHeaders", () => {
  it("strips angle brackets and appends messageId to references without duplicates", () => {
    expect(
      buildReplyHeaders({
        messageId: ["<msg-2@example.com>"],
        references: ["<msg-1@example.com>"],
      })
    ).toEqual({
      inReplyTo: ["msg-2@example.com"],
      references: ["msg-1@example.com", "msg-2@example.com"],
    });

    expect(
      buildReplyHeaders({
        messageId: ["msg-2@example.com"],
        references: ["msg-1@example.com", "<msg-2@example.com>"],
      })
    ).toEqual({
      inReplyTo: ["msg-2@example.com"],
      references: ["msg-1@example.com", "msg-2@example.com"],
    });
  });
});

describe("parseAddressString", () => {
  it("parses both Name <email> and bare email", () => {
    expect(parseAddressString("Alice <alice@example.com>")).toEqual({
      name: "Alice",
      email: "alice@example.com",
    });
    expect(parseAddressString("bob@example.com")).toEqual({
      name: null,
      email: "bob@example.com",
    });
  });
});

describe("serializeEditorHtmlForJmap", () => {
  it("rewrites data-cid images to cid: URLs, strips internal attributes, and prunes deleted images", () => {
    const editorHtml =
      '<p>See screenshot:</p><img src="/mail/api/u/0/blobs/b1?inline=1" data-cid="c1" data-blob-id="b1" alt="shot.png">';
    const known = [
      {
        blobId: "b1",
        name: "shot.png",
        type: "image/png",
        size: 100,
        cid: "c1",
        disposition: "inline" as const,
      },
      {
        blobId: "b2",
        name: "deleted.png",
        type: "image/png",
        size: 200,
        cid: "c2",
        disposition: "inline" as const,
      },
    ];

    const res = serializeEditorHtmlForJmap(editorHtml, known);
    expect(res.htmlBody).toContain('src="cid:c1"');
    expect(res.htmlBody).not.toContain("/api/u/");
    expect(res.htmlBody).not.toContain("data-cid");
    expect(res.htmlBody).not.toContain("data-blob-id");
    expect(res.activeInlineAttachments).toHaveLength(1);
    expect(res.activeInlineAttachments[0].cid).toBe("c1");
    expect(res.activeInlineAttachments[0].disposition).toBe("inline");
  });
});

describe("hydrateCidImagesForEditor", () => {
  it("hydrates cid: images to preview blob URLs with data-cid and data-blob-id", () => {
    const raw = '<p>Hi</p><img src="cid:c1" alt="shot.png">';
    const hydrated = hydrateCidImagesForEditor(
      raw,
      [
        {
          blobId: "b1",
          name: "shot.png",
          type: "image/png",
          size: 100,
          cid: "<c1>",
          disposition: "inline",
        },
      ],
      (p) => `/mail/api/u/0/blobs/${p.blobId}?inline=1`
    );

    expect(hydrated).toContain('src="/mail/api/u/0/blobs/b1?inline=1"');
    expect(hydrated).toContain('data-cid="c1"');
    expect(hydrated).toContain('data-blob-id="b1"');
  });
});

describe("filterVisibleThreadMessages", () => {
  it("hides activeDraftId, previousDraftId, and inline drafts while keeping normal messages", () => {
    const msgs: Array<{ id: string; keywords: Record<string, boolean> }> = [
      { id: "m1", keywords: { $seen: true } },
      { id: "d1", keywords: { $draft: true, $seen: true } },
      { id: "d2", keywords: { $draft: true, $seen: true } },
      { id: "m2", keywords: { $seen: true } },
    ];

    expect(
      filterVisibleThreadMessages(msgs, "d2", "d1", false).map((m) => m.id)
    ).toEqual(["m1", "m2"]);

    expect(
      filterVisibleThreadMessages(msgs, null, null, false).map((m) => m.id)
    ).toEqual(["m1", "d1", "d2", "m2"]);

    expect(
      filterVisibleThreadMessages(msgs, null, null, true).map((m) => m.id)
    ).toEqual(["m1", "m2"]);
  });
});

describe("buildQuotedHtml", () => {
  it("uses Gmail-compatible collapsible quote markup", () => {
    const html = buildQuotedHtml({
      id: "m1",
      blobId: "b1",
      threadId: "t1",
      mailboxIds: {},
      keywords: {},
      size: 10,
      receivedAt: "2026-12-01T00:00:00Z",
      sentAt: null,
      messageId: [],
      inReplyTo: [],
      references: [],
      from: [{ name: "Alice", email: "alice@example.com" }],
      to: [],
      cc: [],
      replyTo: [],
      subject: "Hi",
      preview: "Body",
      hasAttachment: false,
      textBody: "Original text",
      htmlBody: "<html><head><title>x</title></head><body><p>Original html</p></body></html>",
      inlineParts: [],
      attachments: [],
    });

    expect(html).toContain('<div class="gmail_quote gmail_quote_container">');
    expect(html).toContain('<div dir="ltr" class="gmail_attr">');
    expect(html).toContain('<blockquote class="gmail_quote"');
    expect(html).toContain("<p>Original html</p>");
    expect(html).not.toContain("<html>");
    expect(html).not.toContain("<body>");
  });

  it("emits Gmail-collapsible reply htmlBody while stripping XSS inside quoted HTML", async () => {
    const {
      buildOutgoingReplyHtml,
      buildQuotedHtml,
      sanitizeComposerHtml,
    } = await import("./composeHelpers");

    const quoteHtml = buildQuotedHtml({
      id: "m-xss",
      blobId: "b-xss",
      threadId: "t1",
      mailboxIds: {},
      keywords: {},
      size: 10,
      receivedAt: "2026-12-01T08:16:00Z",
      sentAt: null,
      messageId: [],
      inReplyTo: [],
      references: [],
      from: [{ name: "Alice", email: "alice@example.com" }],
      to: [],
      cc: [],
      replyTo: [],
      subject: "Hi",
      preview: "Body",
      hasAttachment: false,
      textBody: null,
      htmlBody:
        '<p>Hello</p><script>alert(1)</script><svg onload="alert(2)"></svg><img src="x" onerror="alert(3)" />',
      inlineParts: [],
      attachments: [],
    });

    const cleanReply = sanitizeComposerHtml("<p>My reply</p>", false);
    const cleanQuote = sanitizeComposerHtml(quoteHtml, false);
    const finalHtml = buildOutgoingReplyHtml(cleanReply, cleanQuote);

    expect(finalHtml).toContain('<div dir="ltr"><p>My reply</p></div>');
    expect(finalHtml).toContain('<div class="gmail_quote gmail_quote_container">');
    expect(finalHtml).toContain('<div dir="ltr" class="gmail_attr">');
    expect(finalHtml).toContain('<blockquote class="gmail_quote"');
    expect(finalHtml).toContain('mailto:alice@example.com');
    expect(finalHtml).not.toContain("<script");
    expect(finalHtml).not.toContain("<svg");
    expect(finalHtml).not.toContain("onerror");
  });

  it("strips dangerous XSS payloads in quoted HTML and composer sanitizer", async () => {
    const { sanitizeComposerHtml } = await import("./composeHelpers");
    const dirty = [
      '<script>alert(1)</script>',
      '<svg onload="alert(2)"><animate onbegin="alert(3)"/></svg>',
      '<iframe src="https://evil.example"></iframe>',
      '<form action="https://evil.example"><button>Submit</button></form>',
      '<style>body{background:url(https://evil.example/t.png)}</style>',
      '<img src="x" onerror="alert(4)" />',
      '<a href="javascript:alert(5)">click</a>',
      '<img src="cid:img1@inline" data-cid="img1@inline" data-blob-id="b1" />',
    ].join("");

    const clean = sanitizeComposerHtml(dirty, true);
    expect(clean).not.toContain("<script");
    expect(clean).not.toContain("<svg");
    expect(clean).not.toContain("<iframe");
    expect(clean).not.toContain("<form");
    expect(clean).not.toContain("<style");
    expect(clean).not.toContain("onerror");
    expect(clean).not.toContain("javascript:");
    expect(clean).toContain('data-cid="img1@inline"');
  });

  it("preserves pasted inline cid: images across serializeEditorHtmlForJmap and sanitizeComposerHtml", async () => {
    const { sanitizeComposerHtml, serializeEditorHtmlForJmap } = await import(
      "./composeHelpers"
    );
    const editorHtml =
      '<p>Screenshot:</p><img src="/mail/api/u/0/blobs/b-png?inline=1" data-cid="img_123@inline" data-blob-id="b-png" alt="image.png" />';
    const inlineAtts = [
      {
        blobId: "b-png",
        name: "image.png",
        type: "image/png",
        size: 1024,
        cid: "img_123@inline",
        disposition: "inline" as const,
      },
    ];

    const { htmlBody, activeInlineAttachments } = serializeEditorHtmlForJmap(
      editorHtml,
      inlineAtts
    );
    const sanitized = sanitizeComposerHtml(htmlBody, false);

    expect(activeInlineAttachments).toHaveLength(1);
    expect(activeInlineAttachments[0].cid).toBe("img_123@inline");
    expect(sanitized).toContain('src="cid:img_123@inline"');
    expect(sanitized).not.toContain("data-cid=");
  });

  it("replies to original recipients when latest message in thread was sent by self", async () => {
    const { computeReplyRecipients } = await import("./composeHelpers");
    const msg = {
      from: [{ name: "Me", email: "me@example.com" }],
      to: [{ name: "External", email: "external@example.org" }],
      cc: [{ name: "Other", email: "other@example.org" }],
      replyTo: [],
    };

    const reply = computeReplyRecipients(msg, ["me@example.com"], "reply");
    expect(reply.to).toEqual([{ name: "External", email: "external@example.org" }]);
    expect(reply.cc).toEqual([]);

    const replyAll = computeReplyRecipients(msg, ["me@example.com"], "replyAll");
    expect(replyAll.to).toEqual([
      { name: "External", email: "external@example.org" },
    ]);
    expect(replyAll.cc).toEqual([{ name: "Other", email: "other@example.org" }]);
  });

  it("preserves rich-text formatting tags and safe inline styles while stripping dangerous CSS url() and XSS", async () => {
    const { sanitizeComposerHtml } = await import("./composeHelpers");
    const rich = [
      "<h1>Heading 1</h1>",
      "<h2>Heading 2</h2>",
      "<blockquote>Quoted line</blockquote>",
      "<pre>const x = 1;</pre>",
      "<s>Strikethrough</s>",
      '<span style="font-size: 18px; color: rgb(220, 38, 38);">Styled</span>',
      '<div style="background: url(https://evil.test/x);">Bad CSS</div>',
      '<script>alert(1)</script><svg onload="alert(2)"></svg>',
    ].join("");

    const clean = sanitizeComposerHtml(rich, false);
    expect(clean).toContain("<h1>Heading 1</h1>");
    expect(clean).toContain("<h2>Heading 2</h2>");
    expect(clean).toContain("<blockquote>Quoted line</blockquote>");
    expect(clean).toContain("<pre>const x = 1;</pre>");
    expect(clean).toContain("<s>Strikethrough</s>");
    expect(clean).toContain("font-size: 18px");
    expect(clean).toContain("rgb(220, 38, 38)");
    expect(clean).not.toContain("evil.test");
    expect(clean).not.toContain("<script");
    expect(clean).not.toContain("<svg");
  });
});
