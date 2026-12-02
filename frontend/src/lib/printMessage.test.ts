import { afterEach, describe, expect, it, vi } from "vitest";
import type { ThreadMessage } from "@/lib/api";
import { buildPrintableEmailHtml, printEmailMessage } from "./printMessage";

const baseMessage: ThreadMessage = {
  id: "msg-1",
  blobId: "blob-msg-1",
  threadId: "thr-1",
  mailboxIds: { "mb-inbox": true },
  keywords: { $seen: true },
  messageId: ["<msg-1@example.com>"],
  subject: 'Q4 Report <Draft> & "Summary"',
  from: [{ name: 'Alice <Admin>', email: "alice@example.com" }],
  to: [{ name: "Bob", email: "bob@example.com" }],
  cc: [{ name: "Carol", email: "carol@example.com" }],
  replyTo: [],
  receivedAt: "2026-12-01T10:30:00Z",
  sentAt: "2026-12-01T10:29:50Z",
  preview: "Fallback preview",
  textBody: "Plain text fallback",
  htmlBody: "<p>Hello <strong>World</strong></p>",
  hasAttachment: true,
  attachments: [
    {
      blobId: "blob-1",
      name: "report <final>.pdf",
      type: "application/pdf",
      size: 2048,
      disposition: "attachment",
      cid: null,
    },
  ],
  inlineParts: [],
  size: 4096,
  inReplyTo: [],
  references: [],
};

describe("printMessage", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("builds printable HTML with escaped headers, metadata, attachments, and strict CSP", () => {
    const html = buildPrintableEmailHtml(
      baseMessage,
      "<p>Sanitized <b>body</b></p>"
    );

    expect(html).toContain(
      "Q4 Report &lt;Draft&gt; &amp; &quot;Summary&quot;"
    );
    expect(html).toContain("Alice &lt;Admin&gt; &lt;alice@example.com&gt;");
    expect(html).toContain("Bob &lt;bob@example.com&gt;");
    expect(html).toContain("Carol &lt;carol@example.com&gt;");
    expect(html).toContain("report &lt;final&gt;.pdf");
    expect(html).toContain("script-src 'none'");
    expect(html).toContain("color-scheme: light");
    expect(html).toContain("<p>Sanitized <b>body</b></p>");
  });

  it("falls back to escaped textBody when sanitizedHtmlBody is empty", () => {
    const html = buildPrintableEmailHtml(
      { ...baseMessage, textBody: "Line 1 <script>alert(1)</script>" },
      ""
    );

    expect(html).toContain("Line 1 &lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).not.toContain("<script>alert(1)</script>");
  });

  it("mounts a hidden print iframe with allow-same-origin allow-modals and never allow-scripts", () => {
    printEmailMessage(baseMessage, 0);

    const iframe = document.body.querySelector("iframe");
    expect(iframe).not.toBeNull();
    expect(iframe?.getAttribute("sandbox")).toBe(
      "allow-same-origin allow-modals"
    );
    expect(iframe?.getAttribute("sandbox")).not.toContain("allow-scripts");
    expect(iframe?.getAttribute("aria-hidden")).toBe("true");
    expect(iframe?.srcdoc).toContain("script-src 'none'");
    expect(iframe?.srcdoc).toContain("<p>Hello <strong>World</strong></p>");
  });
});
