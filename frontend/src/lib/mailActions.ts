import type { MailboxItem } from "@/lib/api";

export function isArchiveMailbox(mb?: MailboxItem | null): boolean {
  if (!mb) return false;
  return (
    mb.role === "archive" || mb.name.trim().toLowerCase() === "archive"
  );
}

export function isJunkMailbox(mb?: MailboxItem | null): boolean {
  if (!mb) return false;
  return (
    mb.role === "junk" || mb.name.trim().toLowerCase() === "junk" || mb.name.trim().toLowerCase() === "junk mail"
  );
}

export function isTrashMailbox(mb?: MailboxItem | null): boolean {
  if (!mb) return false;
  return (
    mb.role === "trash" ||
    mb.name.trim().toLowerCase() === "trash" ||
    mb.name.trim().toLowerCase() === "deleted items"
  );
}

export function findInboxMailbox(
  mailboxes: MailboxItem[]
): MailboxItem | undefined {
  return mailboxes.find(
    (m) => m.role === "inbox" || m.name.trim().toLowerCase() === "inbox"
  );
}

export function findArchiveMailbox(
  mailboxes: MailboxItem[]
): MailboxItem | undefined {
  return mailboxes.find((m) => isArchiveMailbox(m));
}

export function findJunkMailbox(
  mailboxes: MailboxItem[]
): MailboxItem | undefined {
  return mailboxes.find((m) => isJunkMailbox(m));
}

export function findTrashMailbox(
  mailboxes: MailboxItem[]
): MailboxItem | undefined {
  return mailboxes.find((m) => isTrashMailbox(m));
}

export function isThreadArchivedContext(
  activeMailbox: MailboxItem | null,
  threadMailboxIds: string[],
  mailboxes: MailboxItem[]
): boolean {
  if (isArchiveMailbox(activeMailbox)) return true;
  const archiveMb = findArchiveMailbox(mailboxes);
  if (!archiveMb || !threadMailboxIds.includes(archiveMb.id)) return false;
  const inboxMb = findInboxMailbox(mailboxes);
  return !inboxMb || !threadMailboxIds.includes(inboxMb.id);
}

export function isMessageInMailbox(
  msg: { mailboxIds?: Record<string, boolean> },
  mailboxId?: string
): boolean {
  if (!mailboxId) return false;
  return Boolean(msg.mailboxIds?.[mailboxId]);
}

export function isThreadJunkContext(
  activeMailbox: MailboxItem | null,
  messages: Array<{ mailboxIds: Record<string, boolean> }>,
  mailboxes: MailboxItem[]
): boolean {
  if (isJunkMailbox(activeMailbox)) return true;
  const junkMb = findJunkMailbox(mailboxes);
  if (!junkMb) return false;
  return messages.some((m) => isMessageInMailbox(m, junkMb.id));
}

export type ScopedHiddenReason = "junk_or_trash" | "non_junk" | "non_trash" | null;

export function scopeThreadMessages<
  T extends { id: string; mailboxIds: Record<string, boolean> },
>(
  messages: T[],
  activeMailbox: MailboxItem | null,
  mailboxes: MailboxItem[]
): {
  primaryMessages: T[];
  hiddenMessages: T[];
  hiddenReason: ScopedHiddenReason;
} {
  const junkMb = findJunkMailbox(mailboxes);
  const trashMb = findTrashMailbox(mailboxes);

  if (isJunkMailbox(activeMailbox)) {
    const primaryMessages = messages.filter((m) =>
      isMessageInMailbox(m, junkMb?.id)
    );
    const hiddenMessages = messages.filter(
      (m) => !isMessageInMailbox(m, junkMb?.id)
    );
    return {
      primaryMessages,
      hiddenMessages,
      hiddenReason: hiddenMessages.length > 0 ? "non_junk" : null,
    };
  }

  if (isTrashMailbox(activeMailbox)) {
    const primaryMessages = messages.filter((m) =>
      isMessageInMailbox(m, trashMb?.id)
    );
    const hiddenMessages = messages.filter(
      (m) => !isMessageInMailbox(m, trashMb?.id)
    );
    return {
      primaryMessages,
      hiddenMessages,
      hiddenReason: hiddenMessages.length > 0 ? "non_trash" : null,
    };
  }

  const isOnlyJunkOrTrash = (m: T): boolean => {
    const ids = Object.keys(m.mailboxIds || {}).filter((k) => m.mailboxIds[k]);
    if (ids.length === 0) return false;
    return ids.every((id) => id === junkMb?.id || id === trashMb?.id);
  };

  const primaryMessages = messages.filter((m) => !isOnlyJunkOrTrash(m));
  const hiddenMessages = messages.filter((m) => isOnlyJunkOrTrash(m));

  return {
    primaryMessages,
    hiddenMessages,
    hiddenReason: hiddenMessages.length > 0 ? "junk_or_trash" : null,
  };
}

export function getMarkUnreadFromHereIds<T extends { id: string }>(
  messages: T[],
  targetMessageId: string
): string[] {
  const idx = messages.findIndex((m) => m.id === targetMessageId);
  if (idx === -1) return [];
  return messages.slice(idx).map((m) => m.id);
}
