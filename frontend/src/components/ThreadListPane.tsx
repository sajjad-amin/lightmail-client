import { useState, type RefObject } from "react";
import {
  Archive,
  ArchiveRestore,
  CheckSquare,
  Mail,
  MailOpen,
  OctagonAlert,
  RefreshCw,
  Search,
  ShieldCheck,
  Square,
  Trash2,
  X,
} from "lucide-react";
import { AdvancedSearchPopover } from "@/components/AdvancedSearchPopover";
import { FolderLabelsMenu } from "@/components/FolderLabelsMenu";
import { ThreadRow } from "@/components/ThreadRow";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type {
  MailActionType,
  MailboxItem,
  ThreadSummary,
} from "@/lib/api";
import {
  findInboxMailbox,
  isArchiveMailbox,
  isJunkMailbox,
  isTrashMailbox,
} from "@/lib/mailActions";
import {
  formatSearchQuery,
  parseSearchQuery,
  type ParsedSearchQuery,
} from "@/lib/searchParser";
import { cn, formatBytes } from "@/lib/utils";

interface ThreadListPaneProps {
  mailboxes: MailboxItem[];
  activeMailbox: MailboxItem | null;
  threads: ThreadSummary[];
  total: number;
  hasMore: boolean;
  isLoading: boolean;
  isFetching: boolean;
  isFetchingMore: boolean;
  selectedThreadId: string | null;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  searchInputRef?: RefObject<HTMLInputElement | null>;
  unreadOnly: boolean;
  onToggleUnreadOnly: () => void;
  hasAttachment: boolean;
  onToggleHasAttachment: () => void;
  largeOnly: boolean;
  onToggleLargeOnly: () => void;
  onSelectThread: (threadId: string) => void;
  onRefresh: () => void;
  onLoadMore: () => void;
  onRunAction: (
    action: MailActionType,
    threadIds: string[],
    mailboxId?: string,
    targetMailboxId?: string
  ) => Promise<void>;
}

export function ThreadListPane({
  mailboxes,
  activeMailbox,
  threads,
  total,
  hasMore,
  isLoading,
  isFetching,
  isFetchingMore,
  selectedThreadId,
  searchQuery,
  onSearchChange,
  searchInputRef,
  unreadOnly,
  onToggleUnreadOnly,
  hasAttachment,
  onToggleHasAttachment,
  largeOnly,
  onToggleLargeOnly,
  onSelectThread,
  onRefresh,
  onLoadMore,
  onRunAction,
}: ThreadListPaneProps) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [confirmEmpty, setConfirmEmpty] = useState(false);

  const isJunkView = isJunkMailbox(activeMailbox);
  const isTrashOrJunk = isTrashMailbox(activeMailbox) || isJunkView;
  const isArchiveView = isArchiveMailbox(activeMailbox);
  const inboxMailbox = findInboxMailbox(mailboxes);

  const toggleSelect = (e: React.MouseEvent, threadId: string) => {
    e.stopPropagation();
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(threadId)) next.delete(threadId);
      else next.add(threadId);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === threads.length && threads.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(threads.map((t) => t.threadId)));
    }
  };

  const runBulk = async (action: MailActionType) => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    await onRunAction(action, ids);
    setSelectedIds(new Set());
  };

  const parsedSearch = parseSearchQuery(searchQuery);

  const updateParsedFilter = (patch: Partial<ParsedSearchQuery>) => {
    const next: ParsedSearchQuery = { ...parsedSearch, ...patch };
    onSearchChange(formatSearchQuery(next));
  };

  const activeOperatorChips: Array<{
    key: string;
    label: string;
    onRemove: () => void;
  }> = [];
  if (parsedSearch.from) {
    activeOperatorChips.push({
      key: "from",
      label: `From: ${parsedSearch.from}`,
      onRemove: () => updateParsedFilter({ from: undefined }),
    });
  }
  if (parsedSearch.to) {
    activeOperatorChips.push({
      key: "to",
      label: `To: ${parsedSearch.to}`,
      onRemove: () => updateParsedFilter({ to: undefined }),
    });
  }
  if (parsedSearch.subject) {
    activeOperatorChips.push({
      key: "subject",
      label: `Subject: ${parsedSearch.subject}`,
      onRemove: () => updateParsedFilter({ subject: undefined }),
    });
  }
  if (parsedSearch.after) {
    activeOperatorChips.push({
      key: "after",
      label: `After: ${parsedSearch.after}`,
      onRemove: () => updateParsedFilter({ after: undefined }),
    });
  }
  if (parsedSearch.before) {
    activeOperatorChips.push({
      key: "before",
      label: `Before: ${parsedSearch.before}`,
      onRemove: () => updateParsedFilter({ before: undefined }),
    });
  }
  if (parsedSearch.minSize) {
    activeOperatorChips.push({
      key: "minSize",
      label: `> ${formatBytes(parsedSearch.minSize)}`,
      onRemove: () => updateParsedFilter({ minSize: undefined }),
    });
  }
  if (parsedSearch.maxSize) {
    activeOperatorChips.push({
      key: "maxSize",
      label: `< ${formatBytes(parsedSearch.maxSize)}`,
      onRemove: () => updateParsedFilter({ maxSize: undefined }),
    });
  }
  if (parsedSearch.starredOnly) {
    activeOperatorChips.push({
      key: "starred",
      label: "Starred",
      onRemove: () => updateParsedFilter({ starredOnly: undefined }),
    });
  }
  if (parsedSearch.readOnly) {
    activeOperatorChips.push({
      key: "read",
      label: "Read",
      onRemove: () => updateParsedFilter({ readOnly: undefined }),
    });
  }
  if (parsedSearch.scope === "all") {
    activeOperatorChips.push({
      key: "scope",
      label: "All Mail",
      onRemove: () => updateParsedFilter({ scope: undefined }),
    });
  }

  return (
    <section
      className={cn(
        "flex flex-col border-r bg-background min-h-0",
        selectedThreadId
          ? "hidden md:flex md:w-80 lg:w-96 shrink-0"
          : "flex-1 md:flex-none md:w-80 lg:w-96 shrink-0"
      )}
    >
      {/* Top Search + Refresh */}
      <div className="border-b p-3 space-y-2">
        <div className="flex items-center gap-1.5">
          <div className="relative flex-1">
            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              ref={searchInputRef}
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search mail (e.g. from:alice has:attachment)..."
              className={cn("h-8 pl-8 text-xs", searchQuery ? "pr-14" : "pr-8")}
            />
            <div className="absolute right-1.5 top-1 flex items-center gap-0.5">
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => onSearchChange("")}
                  title="Clear search"
                  className="flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
              <AdvancedSearchPopover
                searchQuery={searchQuery}
                activeMailboxName={activeMailbox?.name}
                onApply={onSearchChange}
                onClearAll={() => {
                  onSearchChange("");
                  if (unreadOnly) onToggleUnreadOnly();
                  if (hasAttachment) onToggleHasAttachment();
                  if (largeOnly) onToggleLargeOnly();
                }}
              />
            </div>
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 shrink-0"
            onClick={onRefresh}
            title="Refresh"
          >
            <RefreshCw
              className={cn("h-3.5 w-3.5", isFetching && "animate-spin")}
            />
          </Button>
        </div>

        {/* Active Advanced Filter Chips */}
        {activeOperatorChips.length > 0 && (
          <div className="flex flex-wrap items-center gap-1">
            {activeOperatorChips.map((chip) => (
              <span
                key={chip.key}
                className="inline-flex items-center gap-1 rounded-md border bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary"
              >
                <span>{chip.label}</span>
                <button
                  type="button"
                  onClick={chip.onRemove}
                  className="hover:text-foreground cursor-pointer"
                  title={`Remove ${chip.label}`}
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
            <button
              type="button"
              onClick={() => onSearchChange("")}
              className="ml-1 text-[11px] text-muted-foreground underline hover:text-foreground cursor-pointer"
            >
              Clear all
            </button>
          </div>
        )}

        {/* Filter chips */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleUnreadOnly}
            className={cn(
              "rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors cursor-pointer",
              unreadOnly
                ? "border-primary bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-accent"
            )}
          >
            Unread
          </button>
          <button
            type="button"
            onClick={onToggleHasAttachment}
            className={cn(
              "rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors cursor-pointer",
              hasAttachment
                ? "border-primary bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-accent"
            )}
          >
            Has attachment
          </button>
          <button
            type="button"
            onClick={onToggleLargeOnly}
            className={cn(
              "rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors cursor-pointer",
              largeOnly
                ? "border-primary bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-accent"
            )}
          >
            Large &gt;5 MB
          </button>
        </div>
      </div>

      {/* Bulk Toolbar or Mailbox Header */}
      {selectedIds.size > 0 ? (
        <div className="flex items-center justify-between border-b bg-accent/40 px-3 py-1.5 text-xs">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleSelectAll}
              className="text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <CheckSquare className="h-4 w-4 text-primary" />
            </button>
            <span className="font-medium">{selectedIds.size} selected</span>
          </div>
          <div className="flex items-center gap-1">
            {isJunkView && inboxMailbox ? (
              <Button
                variant="outline"
                size="sm"
                className="h-7 px-2 text-xs text-emerald-600 dark:text-emerald-400"
                title="Report not spam"
                aria-label="Not spam"
                onClick={async () => {
                  const ids = Array.from(selectedIds);
                  if (ids.length === 0) return;
                  await onRunAction("move", ids, undefined, inboxMailbox.id);
                  setSelectedIds(new Set());
                }}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>Not spam</span>
              </Button>
            ) : isArchiveView && inboxMailbox ? (
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                title="Unarchive (Move to Inbox)"
                aria-label="Unarchive (Move to Inbox)"
                onClick={async () => {
                  const ids = Array.from(selectedIds);
                  if (ids.length === 0) return;
                  await onRunAction("move", ids, undefined, inboxMailbox.id);
                  setSelectedIds(new Set());
                }}
              >
                <ArchiveRestore className="h-3.5 w-3.5" />
              </Button>
            ) : (
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                title="Archive"
                onClick={() => runBulk("archive")}
              >
                <Archive className="h-3.5 w-3.5" />
              </Button>
            )}
            {!isTrashOrJunk && (
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                title="Report spam"
                aria-label="Report spam"
                onClick={() => runBulk("spam")}
              >
                <OctagonAlert className="h-3.5 w-3.5" />
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              title="Mark read"
              onClick={() => runBulk("mark_read")}
            >
              <MailOpen className="h-3.5 w-3.5" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              title="Mark unread"
              onClick={() => runBulk("mark_unread")}
            >
              <Mail className="h-3.5 w-3.5" />
            </Button>
            <FolderLabelsMenu
              mailboxes={mailboxes}
              currentMailboxIds={[]}
              compact
              onAction={async (action, targetMailboxId) => {
                const ids = Array.from(selectedIds);
                if (ids.length === 0) return;
                await onRunAction(action, ids, undefined, targetMailboxId);
                if (action === "move") {
                  setSelectedIds(new Set());
                }
              }}
            />
            {isTrashOrJunk ? (
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7 text-destructive hover:text-destructive"
                title="Delete forever"
                onClick={() => runBulk("delete_forever")}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            ) : (
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                title="Move to Trash"
                onClick={() => runBulk("trash")}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-between border-b px-3 py-2 text-xs">
          <div className="flex items-center gap-2">
            {threads.length > 0 && (
              <button
                type="button"
                onClick={toggleSelectAll}
                className="text-muted-foreground hover:text-foreground cursor-pointer"
                title="Select all"
              >
                <Square className="h-3.5 w-3.5" />
              </button>
            )}
            <span className="font-semibold text-foreground">
              {activeMailbox?.name ?? "All Mail"}
            </span>
          </div>
          <span className="text-muted-foreground">{total} conversations</span>
        </div>
      )}

      {/* Empty Trash / Junk banner */}
      {isTrashOrJunk && activeMailbox && threads.length > 0 && (
        <div className="flex items-center justify-between border-b bg-muted/40 px-3 py-1.5 text-xs">
          {confirmEmpty ? (
            <div className="flex w-full items-center justify-between gap-2">
              <span className="text-destructive font-medium">
                Permanently delete all in {activeMailbox.name}?
              </span>
              <div className="flex items-center gap-1">
                <Button
                  size="sm"
                  variant="destructive"
                  className="h-6 px-2 text-[11px]"
                  onClick={async () => {
                    await onRunAction("empty_mailbox", [], activeMailbox.id);
                    setConfirmEmpty(false);
                  }}
                >
                  Confirm
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-6 px-2 text-[11px]"
                  onClick={() => setConfirmEmpty(false)}
                >
                  Cancel
                </Button>
              </div>
            </div>
          ) : (
            <>
              <span className="text-muted-foreground">
                Messages in {activeMailbox.name}
              </span>
              <Button
                size="sm"
                variant="ghost"
                className="h-6 px-2 text-[11px] text-destructive hover:text-destructive"
                onClick={() => setConfirmEmpty(true)}
              >
                Empty {activeMailbox.name}
              </Button>
            </>
          )}
        </div>
      )}

      {/* Thread Rows */}
      <div className="flex-1 overflow-y-auto divide-y">
        {isLoading ? (
          <div className="space-y-2 p-3">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="h-16 rounded-md bg-muted/60 animate-pulse"
              />
            ))}
          </div>
        ) : threads.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-8 text-center text-xs text-muted-foreground">
            <MailOpen className="mb-2 h-7 w-7 opacity-40" />
            <p className="font-medium text-foreground">No conversations</p>
            <p className="mt-1">Try adjusting your search or filter.</p>
          </div>
        ) : (
          threads.map((thread) => (
            <ThreadRow
              key={thread.threadId}
              thread={thread}
              isSelected={thread.threadId === selectedThreadId}
              isChecked={selectedIds.has(thread.threadId)}
              isTrashOrJunk={isTrashOrJunk}
              isArchiveView={isArchiveView}
              isJunkView={isJunkView}
              inboxMailboxId={inboxMailbox?.id}
              onSelect={() => onSelectThread(thread.threadId)}
              onToggleCheck={(e) => toggleSelect(e, thread.threadId)}
              onRunAction={onRunAction}
            />
          ))
        )}

        {hasMore && (
          <div className="p-3 text-center">
            <Button
              variant="outline"
              size="sm"
              className="w-full text-xs"
              disabled={isFetchingMore}
              onClick={onLoadMore}
            >
              {isFetchingMore ? "Loading..." : "Load more"}
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}
