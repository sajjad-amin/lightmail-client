import { useEffect, useState } from "react";
import {
  Archive,
  ArrowLeft,
  FolderInput,
  Forward,
  Loader2,
  Mail,
  MailOpen,
  Reply,
  ReplyAll,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { AttachmentPreviewDialog } from "@/components/AttachmentPreviewDialog";
import { FolderLabelsMenu } from "@/components/FolderLabelsMenu";
import { MessageCard } from "@/components/MessageCard";
import { RawMessageDialog } from "@/components/RawMessageDialog";
import {
  ComposerForm,
  type ComposerInitialData,
} from "@/components/ComposerForm";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  getBlobUrl,
  type AttachmentPart,
  type IdentityItem,
  type MailActionType,
  type MailboxItem,
  type ThreadDetailResponse,
  type ThreadMessage,
} from "@/lib/api";
import {
  buildForwardedHtml,
  buildQuotedHtml,
  buildReplyHeaders,
  computeReplyRecipients,
  dedupeSubjectPrefix,
  filterVisibleThreadMessages,
  hydrateCidImagesForEditor,
} from "@/lib/composeHelpers";
import { cn } from "@/lib/utils";

export type ReplyMode = "reply" | "replyAll" | "forward";

interface ConversationPaneProps {
  slot: number;
  threadId: string | null;
  detail: ThreadDetailResponse | undefined;
  isLoading: boolean;
  mailboxes: MailboxItem[];
  activeMailbox: MailboxItem | null;
  identities: IdentityItem[];
  identitiesLoading?: boolean;
  identitiesError?: string | null;
  onRetryIdentities?: () => void;
  ownEmails: string[];
  maxUploadMb?: number;
  inlineModeRequest?: { mode: ReplyMode; nonce: number } | null;
  onBack: () => void;
  onRunAction: (
    action: MailActionType,
    threadIds: string[],
    mailboxId?: string,
    targetMailboxId?: string
  ) => Promise<void>;
  onSentOrDraftChanged: () => void;
  onResumeDraft: (msg: ThreadMessage) => void;
}

export function ConversationPane({
  slot,
  threadId,
  detail,
  isLoading,
  mailboxes,
  activeMailbox,
  identities,
  identitiesLoading,
  identitiesError,
  onRetryIdentities,
  ownEmails,
  maxUploadMb,
  inlineModeRequest,
  onBack,
  onRunAction,
  onSentOrDraftChanged,
  onResumeDraft: _onResumeDraft,
}: ConversationPaneProps) {
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [inlineComposer, setInlineComposer] = useState<{
    key: string;
    initial: ComposerInitialData;
  } | null>(null);
  const [activeInlineDraftId, setActiveInlineDraftId] = useState<string | null>(
    null
  );
  const [previousInlineDraftId, setPreviousInlineDraftId] = useState<
    string | null
  >(null);
  const [rawMessage, setRawMessage] = useState<ThreadMessage | null>(null);
  const [previewAttachment, setPreviewAttachment] =
    useState<AttachmentPart | null>(null);

  const openInlineDraftResume = (msg: ThreadMessage) => {
    const fromEmail = msg.from[0]?.email?.toLowerCase();
    const matchedIdentity =
      identities.find((i) => i.email.toLowerCase() === fromEmail) ??
      identities[0];
    const rawHtml =
      msg.htmlBody ||
      (msg.textBody ? msg.textBody.replace(/\n/g, "<br>") : "");
    const hydratedHtml = hydrateCidImagesForEditor(
      rawHtml,
      msg.inlineParts,
      (part) =>
        getBlobUrl(slot, part.blobId, {
          name: part.name,
          type: part.type,
          inline: true,
        })
    );
    setActiveInlineDraftId(msg.id);
    setPreviousInlineDraftId(null);
    setInlineComposer({
      key: `inline-draft-${msg.id}-${Date.now()}`,
      initial: {
        draftId: msg.id,
        identityId: matchedIdentity?.id,
        to: msg.to,
        cc: msg.cc,
        bcc: [],
        subject: msg.subject,
        htmlBody: hydratedHtml,
        inReplyTo: msg.inReplyTo,
        references: msg.references,
        attachments: msg.attachments.map((a) => ({
          blobId: a.blobId,
          name: a.name,
          type: a.type,
          size: a.size,
        })),
        inlineAttachments: msg.inlineParts
          .filter((p) => Boolean(p.cid))
          .map((p) => ({
            blobId: p.blobId,
            name: p.name,
            type: p.type,
            size: p.size,
            cid: p.cid!.replace(/^<|>$/g, "").trim(),
            disposition: "inline" as const,
          })),
        showSubject: false,
      },
    });
  };

  const openInlineComposer = (mode: ReplyMode, targetMsg?: ThreadMessage) => {
    const msg = targetMsg ?? detail?.messages[detail.messages.length - 1];
    if (!msg) return;

    if (mode === "forward") {
      const forwardedRaw = buildForwardedHtml(msg);
      const hydratedQuoted = hydrateCidImagesForEditor(
        forwardedRaw,
        msg.inlineParts,
        (part) =>
          getBlobUrl(slot, part.blobId, {
            name: part.name,
            type: part.type,
            inline: true,
          })
      );
      setInlineComposer({
        key: `${msg.id}-forward-${Date.now()}`,
        initial: {
          to: [],
          cc: [],
          bcc: [],
          subject: dedupeSubjectPrefix(msg.subject, "Fwd:"),
          htmlBody: "",
          quotedHtml: hydratedQuoted,
          attachments: msg.attachments.map((a) => ({
            blobId: a.blobId,
            name: a.name,
            type: a.type,
            size: a.size,
          })),
          inlineAttachments: msg.inlineParts
            .filter((p) => Boolean(p.cid))
            .map((p) => ({
              blobId: p.blobId,
              name: p.name,
              type: p.type,
              size: p.size,
              cid: p.cid!.replace(/^<|>$/g, "").trim(),
              disposition: "inline" as const,
            })),
          showSubject: true,
        },
      });
      return;
    }

    const { to, cc } = computeReplyRecipients(msg, ownEmails, mode);
    const { inReplyTo, references } = buildReplyHeaders(msg);
    setInlineComposer({
      key: `${msg.id}-${mode}-${Date.now()}`,
      initial: {
        to,
        cc,
        bcc: [],
        subject: dedupeSubjectPrefix(msg.subject, "Re:"),
        htmlBody: "",
        quotedHtml: buildQuotedHtml(msg),
        inReplyTo,
        references,
        attachments: [],
        showSubject: false,
      },
    });
  };

  // Trigger inline composer from keyboard shortcuts (r / a / f)
  useEffect(() => {
    if (!inlineModeRequest || !detail?.messages.length) return;
    openInlineComposer(inlineModeRequest.mode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inlineModeRequest?.nonce]);

  // Clear inline composer when switching threads
  useEffect(() => {
    setInlineComposer(null);
    setActiveInlineDraftId(null);
    setPreviousInlineDraftId(null);
  }, [threadId]);

  // Reset expanded message set when switching threads: expand unread + latest
  useEffect(() => {
    if (!detail?.messages.length) {
      setExpandedIds(new Set());
      return;
    }
    const next = new Set<string>();
    const lastIdx = detail.messages.length - 1;
    detail.messages.forEach((msg, idx) => {
      const isUnread = !msg.keywords["$seen"];
      if (isUnread || idx === lastIdx) {
        next.add(msg.id);
      }
    });
    setExpandedIds(next);
  }, [detail]);

  if (!threadId) {
    return (
      <main className="hidden md:flex flex-1 flex-col items-center justify-center bg-muted/15 p-8 text-center text-sm text-muted-foreground">
        <MailOpen className="mb-3 h-9 w-9 opacity-30" />
        <p className="font-medium text-foreground">Select a conversation</p>
        <p className="mt-1 text-xs">
          Choose a thread from the list to read messages and attachments.
        </p>
      </main>
    );
  }

  if (isLoading || !detail) {
    return (
      <main className="flex flex-1 items-center justify-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </main>
    );
  }

  const isTrashOrJunk =
    activeMailbox?.role === "trash" || activeMailbox?.role === "junk";
  const isStarred = detail.messages.some((m) => m.keywords["$flagged"]);
  const mailboxMap = new Map(mailboxes.map((m) => [m.id, m.name]));
  const customFolderInThread =
    activeMailbox?.role === "inbox"
      ? mailboxes.find((m) => !m.role && detail.mailboxIds.includes(m.id))
      : undefined;
  const visibleMessages = filterVisibleThreadMessages(
    detail.messages,
    activeInlineDraftId,
    previousInlineDraftId,
    Boolean(inlineComposer)
  );

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <main className="flex flex-1 flex-col bg-background min-w-0 min-h-0">
      {/* Thread Header */}
      <header className="flex items-center justify-between gap-3 border-b px-4 py-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 md:hidden shrink-0"
            onClick={onBack}
          >
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div className="min-w-0">
            <h2 className="truncate text-base font-semibold">
              {detail.subject}
            </h2>
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
              {detail.mailboxIds.map((mbId) => {
                const name = mailboxMap.get(mbId);
                if (!name) return null;
                return (
                  <Badge
                    key={mbId}
                    variant="secondary"
                    className="h-4 px-1.5 text-[10px]"
                  >
                    {name}
                  </Badge>
                );
              })}
              <span className="text-[11px] text-muted-foreground">
                {detail.messages.length}{" "}
                {detail.messages.length === 1 ? "message" : "messages"}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {customFolderInThread && (
            <Button
              variant="outline"
              size="sm"
              className="h-7 px-2 text-xs hidden sm:inline-flex"
              title={`Move all messages back to ${customFolderInThread.name} (remove from Inbox)`}
              onClick={() =>
                onRunAction(
                  "move",
                  [detail.threadId],
                  undefined,
                  customFolderInThread.id
                )
              }
            >
              <FolderInput className="h-3.5 w-3.5" />
              <span className="max-w-28 truncate">
                Move back to {customFolderInThread.name}
              </span>
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            title={isStarred ? "Unstar" : "Star"}
            onClick={() =>
              onRunAction(isStarred ? "unstar" : "star", [detail.threadId])
            }
          >
            <Star
              className={cn(
                "h-4 w-4",
                isStarred && "fill-amber-400 text-amber-400"
              )}
            />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            title="Archive"
            onClick={() => onRunAction("archive", [detail.threadId])}
          >
            <Archive className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            title="Mark unread"
            onClick={() => onRunAction("mark_unread", [detail.threadId])}
          >
            <Mail className="h-4 w-4" />
          </Button>
          <FolderLabelsMenu
            mailboxes={mailboxes}
            currentMailboxIds={detail.mailboxIds}
            onAction={(action, targetMailboxId) =>
              onRunAction(action, [detail.threadId], undefined, targetMailboxId)
            }
          />
          <Button
            variant="ghost"
            size="icon"
            className={cn(
              "h-8 w-8",
              isTrashOrJunk && "text-destructive hover:text-destructive"
            )}
            title={isTrashOrJunk ? "Delete forever" : "Move to Trash"}
            onClick={() =>
              onRunAction(isTrashOrJunk ? "delete_forever" : "trash", [
                detail.threadId,
              ])
            }
          >
            <Trash2 className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="hidden md:inline-flex h-8 w-8"
            title="Close conversation"
            onClick={onBack}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      </header>

      {/* Chronological Message Stack */}
      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {visibleMessages.map((msg: ThreadMessage) => (
          <MessageCard
            key={msg.id}
            slot={slot}
            message={msg}
            isExpanded={expandedIds.has(msg.id)}
            showResumeDraft={Boolean(msg.keywords["$draft"] && !inlineComposer)}
            onToggleExpand={() => toggleExpand(msg.id)}
            onShowOriginal={() => setRawMessage(msg)}
            onPreviewAttachment={(att) => setPreviewAttachment(att)}
            onResumeDraft={() => openInlineDraftResume(msg)}
          />
        ))}

        {/* Inline Reply / Reply All / Forward Panel or Action Buttons */}
        {inlineComposer ? (
          <div className="rounded-xl border shadow-sm overflow-hidden">
            <ComposerForm
              key={inlineComposer.key}
              slot={slot}
              identities={identities}
              identitiesLoading={identitiesLoading}
              identitiesError={identitiesError}
              onRetryIdentities={onRetryIdentities}
              maxUploadMb={maxUploadMb}
              initial={inlineComposer.initial}
              compact
              onDraftIdChange={(newId, oldId) => {
                setActiveInlineDraftId(newId);
                if (oldId) setPreviousInlineDraftId(oldId);
              }}
              onSent={() => {
                setInlineComposer(null);
                setActiveInlineDraftId(null);
                setPreviousInlineDraftId(null);
                onSentOrDraftChanged();
              }}
              onDiscard={() => {
                setInlineComposer(null);
                setActiveInlineDraftId(null);
                setPreviousInlineDraftId(null);
                onSentOrDraftChanged();
              }}
              onDraftSaved={() => onSentOrDraftChanged()}
            />
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2 pt-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => openInlineComposer("reply")}
              title="Reply (r)"
            >
              <Reply className="h-3.5 w-3.5" />
              Reply
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => openInlineComposer("replyAll")}
              title="Reply All (a)"
            >
              <ReplyAll className="h-3.5 w-3.5" />
              Reply All
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => openInlineComposer("forward")}
              title="Forward (f)"
            >
              <Forward className="h-3.5 w-3.5" />
              Forward
            </Button>
          </div>
        )}
      </div>

      <RawMessageDialog
        open={Boolean(rawMessage)}
        slot={slot}
        message={rawMessage}
        onClose={() => setRawMessage(null)}
      />

      <AttachmentPreviewDialog
        open={Boolean(previewAttachment)}
        slot={slot}
        attachment={previewAttachment}
        onClose={() => setPreviewAttachment(null)}
      />
    </main>
  );
}
