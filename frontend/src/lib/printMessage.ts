import type { EmailAddress, ThreadMessage } from "@/lib/api";
import { sanitizeEmailHtml } from "@/components/EmailBodyFrame";
import { formatBytes } from "@/lib/utils";

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatAddrList(addrs: EmailAddress[]): string {
  return addrs
    .map((a) => {
      if (a.name && a.email) return `${a.name} <${a.email}>`;
      return a.name || a.email || "";
    })
    .filter(Boolean)
    .join(", ");
}

export function buildPrintableEmailHtml(
  message: ThreadMessage,
  sanitizedHtmlBody: string
): string {
  const subject = escapeHtml(message.subject || "(no subject)");
  const fromStr = escapeHtml(formatAddrList(message.from) || "Unknown");
  const toStr = escapeHtml(formatAddrList(message.to) || "me");
  const ccStr = formatAddrList(message.cc);
  const dateStr = escapeHtml(
    new Date(message.receivedAt).toLocaleString(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    })
  );

  const bodyContent = sanitizedHtmlBody.trim()
    ? sanitizedHtmlBody
    : `<pre style="white-space:pre-wrap;font-family:inherit;margin:0;">${escapeHtml(
        message.textBody || message.preview || ""
      )}</pre>`;

  const attachmentsBlock =
    message.attachments.length > 0
      ? `<div class="meta-row"><span class="meta-label">Attachments:</span><span>${message.attachments
          .map((a) => `${escapeHtml(a.name)} (${escapeHtml(formatBytes(a.size))})`)
          .join(", ")}</span></div>`
      : "";

  const ccBlock = ccStr
    ? `<div class="meta-row"><span class="meta-label">Cc:</span><span>${escapeHtml(ccStr)}</span></div>`
    : "";

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<meta http-equiv="Content-Security-Policy" content="script-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none';" />
<title>${subject}</title>
<style>
  :root { color-scheme: light; }
  @page { margin: 16mm; }
  html, body {
    margin: 0;
    padding: 0;
    background: #ffffff !important;
    color: #18181b !important;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    font-size: 13px;
    line-height: 1.5;
  }
  .print-wrap { max-width: 780px; margin: 0 auto; padding: 16px; }
  .header {
    border-bottom: 1px solid #d4d4d8;
    padding-bottom: 12px;
    margin-bottom: 16px;
  }
  .subject { font-size: 18px; font-weight: 700; margin: 0 0 8px 0; color: #09090b; }
  .meta-row { display: flex; gap: 8px; margin: 2px 0; font-size: 12px; color: #3f3f46; }
  .meta-label { font-weight: 600; min-width: 78px; color: #18181b; }
  .body img { max-width: 100%; height: auto; }
  .body blockquote {
    margin: 0.5rem 0 0.5rem 0.25rem;
    padding-left: 0.75rem;
    border-left: 2px solid #d4d4d8;
    color: #52525b;
  }
  .body pre, .body code { white-space: pre-wrap; max-width: 100%; }
  .body a { color: #2563eb; }
</style>
</head>
<body>
  <div class="print-wrap">
    <div class="header">
      <h1 class="subject">${subject}</h1>
      <div class="meta-row"><span class="meta-label">From:</span><span>${fromStr}</span></div>
      <div class="meta-row"><span class="meta-label">To:</span><span>${toStr}</span></div>
      ${ccBlock}
      <div class="meta-row"><span class="meta-label">Date:</span><span>${dateStr}</span></div>
      ${attachmentsBlock}
    </div>
    <div class="body">${bodyContent}</div>
  </div>
</body>
</html>`;
}

export function printEmailMessage(message: ThreadMessage, slot: number): void {
  const sanitizedHtml = message.htmlBody
    ? sanitizeEmailHtml(message.htmlBody, slot, message.inlineParts, false).html
    : "";
  const printableHtml = buildPrintableEmailHtml(message, sanitizedHtml);

  const iframe = document.createElement("iframe");
  iframe.setAttribute("sandbox", "allow-same-origin allow-modals");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.setAttribute("aria-hidden", "true");

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    iframe.remove();
  };

  const fallbackTimer = window.setTimeout(cleanup, 60_000);

  iframe.onload = () => {
    const win = iframe.contentWindow;
    if (!win) {
      window.clearTimeout(fallbackTimer);
      cleanup();
      return;
    }

    const triggerPrint = () => {
      try {
        win.addEventListener(
          "afterprint",
          () => {
            window.clearTimeout(fallbackTimer);
            cleanup();
          },
          { once: true }
        );
        win.focus();
        win.print();
      } catch {
        window.clearTimeout(fallbackTimer);
        cleanup();
      }
    };

    const doc = iframe.contentDocument;
    const imgs = doc ? Array.from(doc.querySelectorAll("img")) : [];
    const pending = imgs.filter((img) => !img.complete);
    if (pending.length === 0) {
      triggerPrint();
      return;
    }

    let printed = false;
    const runOnce = () => {
      if (printed) return;
      printed = true;
      triggerPrint();
    };
    const imgTimeout = window.setTimeout(runOnce, 500);
    let remaining = pending.length;
    for (const img of pending) {
      const done = () => {
        remaining--;
        if (remaining <= 0) {
          window.clearTimeout(imgTimeout);
          runOnce();
        }
      };
      img.addEventListener("load", done, { once: true });
      img.addEventListener("error", done, { once: true });
    }
  };

  iframe.srcdoc = printableHtml;
  document.body.appendChild(iframe);
}
