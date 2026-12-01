import type { MailboxItem } from "@/lib/api";

export function mailboxHashPrefix(mb: MailboxItem): string {
  switch (mb.role) {
    case "inbox":
    case "sent":
    case "drafts":
    case "archive":
    case "junk":
    case "trash":
      return `#${mb.role}`;
    default:
      return `#folder/${encodeURIComponent(mb.id)}`;
  }
}

export function parseHashRoute(hash: string): {
  viewKey: string;
  threadId: string | null;
} {
  const clean = hash.startsWith("#") ? hash.slice(1) : hash;
  if (!clean) return { viewKey: "inbox", threadId: null };

  if (clean.startsWith("folder/")) {
    const rest = clean.slice("folder/".length);
    const parts = rest.split("/");
    return {
      viewKey: `folder/${parts[0]}`,
      threadId: parts[1] ? decodeURIComponent(parts[1]) : null,
    };
  }

  const parts = clean.split("/");
  return {
    viewKey: parts[0] || "inbox",
    threadId: parts[1] ? decodeURIComponent(parts[1]) : null,
  };
}

export function loadFolderOrder(jmapAccountId?: string): string[] {
  if (!jmapAccountId) return [];
  try {
    const raw = window.localStorage.getItem(
      `lightmail_folder_order_${jmapAccountId}`
    );
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === "string")
      : [];
  } catch {
    return [];
  }
}

export function saveFolderOrder(jmapAccountId: string | undefined, ids: string[]) {
  if (!jmapAccountId) return;
  try {
    window.localStorage.setItem(
      `lightmail_folder_order_${jmapAccountId}`,
      JSON.stringify(ids)
    );
  } catch {
    // ignore storage quota errors
  }
}
