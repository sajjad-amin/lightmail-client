import DOMPurify from "dompurify";
import type {
  AttachmentPart,
  ComposeAttachment,
  EmailAddress,
  ThreadMessage,
} from "@/lib/api";

const COMPOSER_FORBID_TAGS = [
  "script",
  "object",
  "embed",
  "form",
  "iframe",
  "frame",
  "frameset",
  "meta",
  "base",
  "link",
  "svg",
  "math",
  "style",
];

const COMPOSER_FORBID_ATTR = [
  "onerror",
  "onload",
  "onclick",
  "onmouseover",
  "onfocus",
  "onblur",
  "formaction",
];

export function sanitizeComposerHtml(
  rawHtml: string,
  allowDataCid = false
): string {
  const clean = DOMPurify.sanitize(rawHtml || "", {
    FORBID_TAGS: COMPOSER_FORBID_TAGS,
    FORBID_ATTR: COMPOSER_FORBID_ATTR,
    ALLOW_DATA_ATTR: false,
    ADD_ATTR: allowDataCid ? ["data-cid", "data-blob-id", "dir"] : ["dir"],
  });

  if (!/url\s*\(|expression\s*\(|@import/i.test(clean)) {
    return clean;
  }

  const doc = new DOMParser().parseFromString(clean, "text/html");
  for (const el of Array.from(doc.querySelectorAll("[style]"))) {
    const styleVal = el.getAttribute("style") || "";
    if (/url\s*\(|expression\s*\(|@import/i.test(styleVal)) {
      const safe = styleVal
        .replace(/url\s*\([^)]*\)/gi, "none")
        .replace(/expression\s*\([^)]*\)/gi, "none")
        .replace(/@import[^;]*;?/gi, "");
      el.setAttribute("style", safe);
    }
  }
  return doc.body.innerHTML;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidEmail(email: string): boolean {
  return EMAIL_RE.test(email.trim());
}

export function parseAddressString(raw: string): EmailAddress | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const angleMatch = trimmed.match(/^(?:"?([^"]*?)"?\s*)?<([^<>]+)>$/);
  if (angleMatch) {
    const name = angleMatch[1]?.trim() || null;
    const email = angleMatch[2].trim();
    return { name, email };
  }

  return { name: null, email: trimmed };
}

export function dedupeSubjectPrefix(
  subject: string,
  prefix: "Re:" | "Fwd:"
): string {
  const clean = subject.trim();
  if (!clean) return prefix;
  const re = prefix === "Re:" ? /^re:\s*/i : /^(fwd?|fw):\s*/i;
  if (re.test(clean)) {
    return clean;
  }
  return `${prefix} ${clean}`;
}

function dedupeAddresses(
  list: EmailAddress[],
  excludeLower: Set<string>
): EmailAddress[] {
  const seen = new Set<string>();
  const out: EmailAddress[] = [];
  for (const addr of list) {
    const email = addr.email?.trim();
    if (!email) continue;
    const lower = email.toLowerCase();
    if (excludeLower.has(lower) || seen.has(lower)) continue;
    seen.add(lower);
    out.push({ name: addr.name?.trim() || null, email });
  }
  return out;
}

export function computeReplyRecipients(
  msg: Pick<ThreadMessage, "from" | "to" | "cc" | "replyTo">,
  ownEmails: string[],
  mode: "reply" | "replyAll"
): { to: EmailAddress[]; cc: EmailAddress[] } {
  const ownSet = new Set(
    ownEmails.map((e) => e.trim().toLowerCase()).filter(Boolean)
  );
  const primaryReplyTarget =
    msg.replyTo.length > 0 ? msg.replyTo : msg.from;

  if (mode === "reply") {
    let to = dedupeAddresses(primaryReplyTarget, ownSet);
    if (to.length === 0) {
      to = dedupeAddresses(msg.to, ownSet);
    }
    if (to.length === 0) {
      to = dedupeAddresses(primaryReplyTarget, new Set());
    }
    return {
      to,
      cc: [],
    };
  }

  // For Reply All, To gets replyTo || from (unless all of them are us, in which case fall back)
  let to = dedupeAddresses(primaryReplyTarget, ownSet);
  if (to.length === 0) {
    to = dedupeAddresses(msg.to, ownSet);
  }
  if (to.length === 0) {
    to = dedupeAddresses(primaryReplyTarget, new Set());
  }

  const toSet = new Set(
    to.map((a) => a.email?.toLowerCase() ?? "").filter(Boolean)
  );
  const ccExclude = new Set([...ownSet, ...toSet]);
  const cc = dedupeAddresses([...msg.to, ...msg.cc], ccExclude);

  return { to, cc };
}

function stripAngleBrackets(id: string): string {
  return id.trim().replace(/^<+|>+$/g, "").trim();
}

export function buildReplyHeaders(
  msg: Pick<ThreadMessage, "messageId" | "references">
): { inReplyTo: string[]; references: string[] } {
  const msgId = msg.messageId?.[0] ? stripAngleBrackets(msg.messageId[0]) : "";
  const inReplyTo = msgId ? [msgId] : [];
  const seen = new Set<string>();
  const refs: string[] = [];
  for (const raw of [...(msg.references ?? []), ...(msgId ? [msgId] : [])]) {
    const clean = stripAngleBrackets(raw);
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      refs.push(clean);
    }
  }
  return { inReplyTo, references: refs };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatAddrText(addr: EmailAddress): string {
  if (addr.name && addr.email) return `${addr.name} <${addr.email}>`;
  return addr.name || addr.email || "";
}

function extractCleanQuotedBody(msg: ThreadMessage): string {
  const rawHtml = msg.htmlBody?.trim();
  if (rawHtml) {
    const sanitized = sanitizeComposerHtml(rawHtml, true);
    const doc = new DOMParser().parseFromString(sanitized, "text/html");
    return doc.body.innerHTML || sanitized;
  }
  const text = msg.textBody || msg.preview || "";
  return `<div>${escapeHtml(text).replace(/\n/g, "<br>\n")}</div>`;
}

function formatGmailAttributionDate(isoDate: string): string {
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return isoDate;
  const datePart = new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(d);
  const timePart = new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(d);
  return `${datePart} at ${timePart}`;
}

function formatGmailAttrSender(addrs: EmailAddress[]): string {
  const formatted = addrs
    .map((addr) => {
      const email = addr.email?.trim();
      const name = addr.name?.trim();
      if (name && email) {
        const safeEmail = escapeHtml(email);
        return `${escapeHtml(name)} &lt;<a href="mailto:${safeEmail}">${safeEmail}</a>&gt;`;
      }
      if (email) {
        const safeEmail = escapeHtml(email);
        return `&lt;<a href="mailto:${safeEmail}">${safeEmail}</a>&gt;`;
      }
      return name ? escapeHtml(name) : "";
    })
    .filter(Boolean);
  return formatted.length > 0 ? formatted.join(", ") : "Unknown";
}

export function buildQuotedHtml(msg: ThreadMessage): string {
  const senderHtml = formatGmailAttrSender(msg.from);
  const dateStr = formatGmailAttributionDate(msg.receivedAt);
  const body = extractCleanQuotedBody(msg);

  return (
    `<br><div class="gmail_quote gmail_quote_container">` +
    `<div dir="ltr" class="gmail_attr">On ${escapeHtml(dateStr)}, ${senderHtml} wrote:<br></div>` +
    `<blockquote class="gmail_quote" style="margin:0px 0px 0px 0.8ex;border-left:1px solid rgb(204,204,204);padding-left:1ex">` +
    body +
    `</blockquote></div>`
  );
}

export function buildOutgoingReplyHtml(
  sanitizedReplyHtml: string,
  sanitizedQuoteHtml?: string
): string {
  const replyBlock = `<div dir="ltr">${sanitizedReplyHtml}</div>`;
  if (!sanitizedQuoteHtml?.trim()) {
    return replyBlock;
  }
  return `${replyBlock}${sanitizedQuoteHtml}`;
}

export function buildForwardedHtml(msg: ThreadMessage): string {
  const fromStr = msg.from.map(formatAddrText).filter(Boolean).join(", ") || "Unknown";
  const toStr = msg.to.map(formatAddrText).filter(Boolean).join(", ");
  const dateStr = new Date(msg.receivedAt).toLocaleString();
  const body = extractCleanQuotedBody(msg);

  return (
    `<div class="gmail_quote">` +
    `<div class="gmail_attr">---------- Forwarded message ---------<br>` +
    `From: ${escapeHtml(fromStr)}<br>` +
    `Date: ${escapeHtml(dateStr)}<br>` +
    `Subject: ${escapeHtml(msg.subject)}<br>` +
    (toStr ? `To: ${escapeHtml(toStr)}<br>` : "") +
    `</div><br>` +
    body +
    `</div>`
  );
}

export function serializeEditorHtmlForJmap(
  editorHtml: string,
  knownInlineAttachments: ComposeAttachment[]
): { htmlBody: string; activeInlineAttachments: ComposeAttachment[] } {
  const parser = new DOMParser();
  const doc = parser.parseFromString(editorHtml || "", "text/html");
  const activeCids = new Set<string>();

  const imgs = Array.from(doc.querySelectorAll("img"));
  for (const img of imgs) {
    const dataCid = img.getAttribute("data-cid")?.trim();
    if (dataCid) {
      activeCids.add(dataCid);
      img.setAttribute("src", `cid:${dataCid}`);
      img.removeAttribute("data-cid");
      img.removeAttribute("data-blob-id");
      continue;
    }

    const src = (img.getAttribute("src") || "").trim();
    if (src.toLowerCase().startsWith("cid:")) {
      const cidVal = src.slice(4).trim();
      if (cidVal) {
        activeCids.add(cidVal);
      }
    }
  }

  const activeInlineAttachments = knownInlineAttachments
    .filter((att) => att.cid && activeCids.has(att.cid))
    .map((att) => ({
      ...att,
      disposition: "inline" as const,
    }));

  return {
    htmlBody: doc.body.innerHTML,
    activeInlineAttachments,
  };
}

export function hydrateCidImagesForEditor(
  html: string,
  inlineParts: AttachmentPart[],
  blobUrlBuilder: (part: AttachmentPart) => string
): string {
  if (!html || inlineParts.length === 0) return html;

  const cidMap = new Map<string, { part: AttachmentPart; cleanCid: string }>();
  for (const part of inlineParts) {
    if (part.cid) {
      const cleanCid = part.cid.replace(/^<|>$/g, "").trim();
      if (cleanCid) {
        cidMap.set(cleanCid.toLowerCase(), { part, cleanCid });
      }
    }
  }

  if (cidMap.size === 0) return html;

  const parser = new DOMParser();
  const doc = parser.parseFromString(html, "text/html");
  const imgs = Array.from(doc.querySelectorAll("img[src]"));

  for (const img of imgs) {
    const src = (img.getAttribute("src") || "").trim();
    if (!src.toLowerCase().startsWith("cid:")) continue;
    const key = src.slice(4).replace(/^<|>$/g, "").trim().toLowerCase();
    const entry = cidMap.get(key);
    if (!entry) continue;

    img.setAttribute("src", blobUrlBuilder(entry.part));
    img.setAttribute("data-cid", entry.cleanCid);
    img.setAttribute("data-blob-id", entry.part.blobId);
  }

  return doc.body.innerHTML;
}

export function filterVisibleThreadMessages<
  T extends { id: string; keywords: Record<string, boolean> },
>(
  messages: T[],
  activeDraftId?: string | null,
  previousDraftId?: string | null,
  hasActiveInlineDraft = false
): T[] {
  return messages.filter((msg) => {
    if (!msg.keywords?.["$draft"]) return true;
    if (activeDraftId && msg.id === activeDraftId) return false;
    if (previousDraftId && msg.id === previousDraftId) return false;
    if (hasActiveInlineDraft) return false;
    return true;
  });
}
