import {
  Archive,
  ArchiveRestore,
  CheckSquare,
  Mail,
  MailOpen,
  OctagonAlert,
  Paperclip,
  ShieldCheck,
  Square,
  Star,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { MailActionType, ThreadSummary } from "@/lib/api";
import { cn, formatRelativeDate } from "@/lib/utils";

interface ThreadRowProps {
  thread: ThreadSummary;
  isSelected: boolean;
  isChecked: boolean;
  isTrashOrJunk: boolean;
  isArchiveView: boolean;
  isJunkView: boolean;
  inboxMailboxId?: string;
  onSelect: () => void;
  onToggleCheck: (e: React.MouseEvent) => void;
  onRunAction: (
    action: MailActionType,
    threadIds: string[],
    mailboxId?: string,
    targetMailboxId?: string
  ) => Promise<void>;
}

function formatParticipants(thread: ThreadSummary): string {
  if (thread.participants.length === 0) return "(Unknown)";
  return thread.participants
    .slice(0, 3)
    .map((p) => p.name?.trim() || p.email || "Unknown")
    .join(", ");
}

export function ThreadRow({
  thread,
  isSelected,
  isChecked,
  isTrashOrJunk,
  isArchiveView,
  isJunkView,
  inboxMailboxId,
  onSelect,
  onToggleCheck,
  onRunAction,
}: ThreadRowProps) {
  const isUnread = thread.unreadCount > 0;

  return (
    <div
      onClick={onSelect}
      className={cn(
        "group relative flex cursor-pointer items-start gap-2.5 px-3 py-2.5 transition-colors hover:bg-accent/50",
        isSelected && "bg-accent",
        isUnread && "bg-card"
      )}
    >
      <div className="flex flex-col items-center gap-2 pt-0.5">
        <button
          type="button"
          onClick={onToggleCheck}
          className="text-muted-foreground hover:text-foreground cursor-pointer"
        >
          {isChecked ? (
            <CheckSquare className="h-4 w-4 text-primary" />
          ) : (
            <Square className="h-4 w-4 opacity-50 group-hover:opacity-100" />
          )}
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onRunAction(thread.isStarred ? "unstar" : "star", [
              thread.threadId,
            ]);
          }}
          className="cursor-pointer"
          title={thread.isStarred ? "Unstar" : "Star"}
        >
          <Star
            className={cn(
              "h-3.5 w-3.5",
              thread.isStarred
                ? "fill-amber-400 text-amber-400"
                : "text-muted-foreground/50 hover:text-amber-400"
            )}
          />
        </button>
      </div>

      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            {isUnread && (
              <span className="h-2 w-2 shrink-0 rounded-full bg-blue-500" />
            )}
            <span
              className={cn(
                "truncate text-xs",
                isUnread
                  ? "font-semibold text-foreground"
                  : "font-medium text-muted-foreground"
              )}
            >
              {formatParticipants(thread)}
            </span>
            {thread.messageCount > 1 && (
              <Badge
                variant="secondary"
                className="h-4 px-1 text-[10px] font-normal"
              >
                {thread.messageCount}
              </Badge>
            )}
          </div>
          <span className="shrink-0 text-[11px] text-muted-foreground">
            {formatRelativeDate(thread.latestReceivedAt)}
          </span>
        </div>

        <div className="flex items-center justify-between gap-1.5">
          <div
            className={cn(
              "truncate text-xs",
              isUnread
                ? "font-semibold text-foreground"
                : "text-foreground/90"
            )}
          >
            {thread.subject}
          </div>
          {thread.hasAttachment && (
            <Paperclip className="h-3 w-3 shrink-0 text-muted-foreground" />
          )}
        </div>

        <p className="truncate text-[11px] text-muted-foreground">
          {thread.snippet}
        </p>
      </div>

      {/* Quick hover actions */}
      <div className="hidden group-hover:flex items-center gap-0.5 absolute right-2 bottom-2 rounded-md border bg-background/95 px-1 py-0.5 shadow-xs">
        {isJunkView && inboxMailboxId ? (
          <button
            type="button"
            title="Report not spam"
            aria-label="Report not spam"
            onClick={(e) => {
              e.stopPropagation();
              onRunAction("move", [thread.threadId], undefined, inboxMailboxId);
            }}
            className="rounded p-1 text-emerald-600 dark:text-emerald-400 hover:bg-accent cursor-pointer"
          >
            <ShieldCheck className="h-3 w-3" />
          </button>
        ) : isArchiveView && inboxMailboxId ? (
          <button
            type="button"
            title="Unarchive (Move to Inbox)"
            aria-label="Unarchive (Move to Inbox)"
            onClick={(e) => {
              e.stopPropagation();
              onRunAction("move", [thread.threadId], undefined, inboxMailboxId);
            }}
            className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
          >
            <ArchiveRestore className="h-3 w-3" />
          </button>
        ) : (
          <button
            type="button"
            title="Archive"
            onClick={(e) => {
              e.stopPropagation();
              onRunAction("archive", [thread.threadId]);
            }}
            className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
          >
            <Archive className="h-3 w-3" />
          </button>
        )}
        {!isTrashOrJunk && (
          <button
            type="button"
            title="Report spam"
            aria-label="Report spam"
            onClick={(e) => {
              e.stopPropagation();
              onRunAction("spam", [thread.threadId]);
            }}
            className="rounded p-1 text-muted-foreground hover:bg-amber-500/15 hover:text-amber-600 dark:hover:text-amber-400 cursor-pointer"
          >
            <OctagonAlert className="h-3 w-3" />
          </button>
        )}
        <button
          type="button"
          title={isUnread ? "Mark read" : "Mark unread"}
          onClick={(e) => {
            e.stopPropagation();
            onRunAction(isUnread ? "mark_read" : "mark_unread", [
              thread.threadId,
            ]);
          }}
          className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
        >
          {isUnread ? (
            <MailOpen className="h-3 w-3" />
          ) : (
            <Mail className="h-3 w-3" />
          )}
        </button>
        <button
          type="button"
          title={isTrashOrJunk ? "Delete forever" : "Trash"}
          onClick={(e) => {
            e.stopPropagation();
            onRunAction(isTrashOrJunk ? "delete_forever" : "trash", [
              thread.threadId,
            ]);
          }}
          className="rounded p-1 text-muted-foreground hover:bg-destructive/15 hover:text-destructive cursor-pointer"
        >
          <Trash2 className="h-3 w-3" />
        </button>
      </div>
    </div>
  );
}
