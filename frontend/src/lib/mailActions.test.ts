import { describe, expect, it } from "vitest";
import type { MailboxItem, ThreadMessage } from "@/lib/api";
import {
  findInboxMailbox,
  findJunkMailbox,
  findTrashMailbox,
  getMarkUnreadFromHereIds,
  isArchiveMailbox,
  isMessageInMailbox,
  isThreadArchivedContext,
  isThreadJunkContext,
  scopeThreadMessages,
} from "./mailActions";

const mailboxes: MailboxItem[] = [
  {
    id: "mb-inbox",
    name: "Inbox",
    role: "inbox",
    parentId: null,
    sortOrder: 1,
    totalEmails: 10,
    unreadEmails: 2,
    totalThreads: 8,
    unreadThreads: 2,
  },
  {
    id: "mb-archive",
    name: "Archive",
    role: "archive",
    parentId: null,
    sortOrder: 4,
    totalEmails: 5,
    unreadEmails: 0,
    totalThreads: 5,
    unreadThreads: 0,
  },
  {
    id: "mb-junk",
    name: "Junk Mail",
    role: "junk",
    parentId: null,
    sortOrder: 5,
    totalEmails: 1,
    unreadEmails: 0,
    totalThreads: 1,
    unreadThreads: 0,
  },
  {
    id: "mb-trash",
    name: "Trash",
    role: "trash",
    parentId: null,
    sortOrder: 6,
    totalEmails: 1,
    unreadEmails: 0,
    totalThreads: 1,
    unreadThreads: 0,
  },
];

function makeMsg(id: string, mailboxIds: Record<string, boolean>): ThreadMessage {
  return {
    id,
    blobId: `blob-${id}`,
    threadId: "thr-1",
    mailboxIds,
    keywords: { $seen: true },
    messageId: [`<${id}@example.com>`],
    subject: "Subject",
    from: [{ name: "Sender", email: "sender@example.com" }],
    to: [{ name: "Me", email: "me@example.com" }],
    cc: [],
    replyTo: [],
    receivedAt: "2026-12-01T10:00:00Z",
    sentAt: "2026-12-01T10:00:00Z",
    preview: "Preview",
    textBody: "Body",
    htmlBody: "<p>Body</p>",
    hasAttachment: false,
    attachments: [],
    inlineParts: [],
    size: 100,
    inReplyTo: [],
    references: [],
  };
}

describe("mailActions", () => {
  it("detects archived context from active mailbox or thread mailboxIds", () => {
    expect(isArchiveMailbox(mailboxes[1])).toBe(true);
    expect(isArchiveMailbox(mailboxes[0])).toBe(false);
    expect(findInboxMailbox(mailboxes)?.id).toBe("mb-inbox");
    expect(findJunkMailbox(mailboxes)?.id).toBe("mb-junk");

    // Active mailbox is Archive
    expect(isThreadArchivedContext(mailboxes[1], ["mb-archive"], mailboxes)).toBe(
      true
    );
    // Thread in Archive and NOT in Inbox
    expect(isThreadArchivedContext(null, ["mb-archive"], mailboxes)).toBe(true);
    // Thread in both Inbox and Archive -> not archived-only
    expect(
      isThreadArchivedContext(
        mailboxes[0],
        ["mb-inbox", "mb-archive"],
        mailboxes
      )
    ).toBe(false);
  });

  it("computes mark unread from here subset in chronological order", () => {
    const msgs = [{ id: "m1" }, { id: "m2" }, { id: "m3" }, { id: "m4" }];
    expect(getMarkUnreadFromHereIds(msgs, "m2")).toEqual(["m2", "m3", "m4"]);
    expect(getMarkUnreadFromHereIds(msgs, "m4")).toEqual(["m4"]);
    expect(getMarkUnreadFromHereIds(msgs, "missing")).toEqual([]);
  });

  it("detects junk context and message mailbox membership", () => {
    const junk = findJunkMailbox(mailboxes)!;
    const trash = findTrashMailbox(mailboxes)!;
    expect(junk.id).toBe("mb-junk");
    expect(trash.id).toBe("mb-trash");

    const junkMsg = makeMsg("m-junk", { "mb-junk": true });
    const inboxMsg = makeMsg("m-inbox", { "mb-inbox": true });
    expect(isThreadJunkContext(junk, [inboxMsg], mailboxes)).toBe(true);
    expect(isThreadJunkContext(mailboxes[0], [junkMsg], mailboxes)).toBe(true);
    expect(isThreadJunkContext(mailboxes[0], [inboxMsg], mailboxes)).toBe(false);

    expect(isMessageInMailbox(junkMsg, junk.id)).toBe(true);
    expect(isMessageInMailbox(inboxMsg, junk.id)).toBe(false);
    expect(isMessageInMailbox(inboxMsg, undefined)).toBe(false);
  });

  it("scopes thread messages cleanly for Inbox, Junk Mail, and Trash", () => {
    const inbox = mailboxes[0];
    const junk = mailboxes[2];
    const trash = mailboxes[3];

    const mInbox = makeMsg("m1", { "mb-inbox": true });
    const mJunk = makeMsg("m2", { "mb-junk": true });
    const mTrash = makeMsg("m3", { "mb-trash": true });
    const all = [mInbox, mJunk, mTrash];

    const inInbox = scopeThreadMessages(all, inbox, mailboxes);
    expect(inInbox.primaryMessages.map((m) => m.id)).toEqual(["m1"]);
    expect(inInbox.hiddenMessages.map((m) => m.id)).toEqual(["m2", "m3"]);
    expect(inInbox.hiddenReason).toBe("junk_or_trash");

    const inJunk = scopeThreadMessages(all, junk, mailboxes);
    expect(inJunk.primaryMessages.map((m) => m.id)).toEqual(["m2"]);
    expect(inJunk.hiddenMessages.map((m) => m.id)).toEqual(["m1", "m3"]);
    expect(inJunk.hiddenReason).toBe("non_junk");

    const inTrash = scopeThreadMessages(all, trash, mailboxes);
    expect(inTrash.primaryMessages.map((m) => m.id)).toEqual(["m3"]);
    expect(inTrash.hiddenMessages.map((m) => m.id)).toEqual(["m1", "m2"]);
    expect(inTrash.hiddenReason).toBe("non_trash");
  });
});
