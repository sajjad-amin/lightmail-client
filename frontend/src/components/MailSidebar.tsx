import { useMemo, useState } from "react";
import {
  Archive,
  ArrowUpDown,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  FileText,
  Folder,
  GripVertical,
  Inbox,
  Keyboard,
  Moon,
  PenSquare,
  Pencil,
  Plus,
  Search,
  Send,
  ShieldAlert,
  Sun,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import { AccountSwitcher } from "@/components/AccountSwitcher";
import { BrandMark } from "@/components/BrandMark";
import { DisplayPrefsPopover } from "@/components/DisplayPrefsPopover";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type {
  MailboxItem,
  PublicConfig,
  QuotaSummary,
  SessionAccount,
} from "@/lib/api";
import { mailboxHashPrefix } from "@/lib/mailRoutes";
import { cn, formatBytes } from "@/lib/utils";

interface MailSidebarProps {
  config: PublicConfig;
  accounts: SessionAccount[];
  slotIndex: number;
  isDark: boolean;
  onToggleTheme: () => void;
  mailboxesLoading: boolean;
  systemMailboxes: MailboxItem[];
  customMailboxes: MailboxItem[];
  activeMailbox: MailboxItem | null;
  quota: QuotaSummary | null;
  mobileDrawerOpen: boolean;
  onCloseMobileDrawer: () => void;
  onNavigateMailbox: (hash: string) => void;
  onOpenCompose: () => void;
  onCreateFolder: () => void;
  onRenameFolder: (mailbox: MailboxItem) => void;
  onDeleteFolder: (mailbox: MailboxItem) => void;
  onReorderFolders: (orderedIds: string[]) => void;
  onOpenShortcuts: () => void;
}

function roleIcon(role: string | null) {
  switch (role) {
    case "inbox":
      return Inbox;
    case "drafts":
      return FileText;
    case "sent":
      return Send;
    case "archive":
      return Archive;
    case "junk":
      return ShieldAlert;
    case "trash":
      return Trash2;
    default:
      return Folder;
  }
}

export function MailSidebar({
  config,
  accounts,
  slotIndex,
  isDark,
  onToggleTheme,
  mailboxesLoading,
  systemMailboxes,
  customMailboxes,
  activeMailbox,
  quota,
  mobileDrawerOpen,
  onCloseMobileDrawer,
  onNavigateMailbox,
  onOpenCompose,
  onCreateFolder,
  onRenameFolder,
  onDeleteFolder,
  onReorderFolders,
  onOpenShortcuts,
}: MailSidebarProps) {
  const [folderSearchOpen, setFolderSearchOpen] = useState(false);
  const [folderSearchQuery, setFolderSearchQuery] = useState("");
  const [folderReorderMode, setFolderReorderMode] = useState(false);
  const [draggedFolderId, setDraggedFolderId] = useState<string | null>(null);
  const [dragOverFolderId, setDragOverFolderId] = useState<string | null>(null);

  const filteredCustomMailboxes = useMemo(() => {
    const q = folderSearchQuery.trim().toLowerCase();
    if (!q) return customMailboxes;
    return customMailboxes.filter((m) => m.name.toLowerCase().includes(q));
  }, [customMailboxes, folderSearchQuery]);

  const isFilteringFolders = folderSearchQuery.trim().length > 0;

  const moveCustomFolder = (mailboxId: string, delta: -1 | 1) => {
    const ids = customMailboxes.map((m) => m.id);
    const idx = ids.indexOf(mailboxId);
    const targetIdx = idx + delta;
    if (idx < 0 || targetIdx < 0 || targetIdx >= ids.length) return;
    const next = [...ids];
    [next[idx], next[targetIdx]] = [next[targetIdx], next[idx]];
    onReorderFolders(next);
  };

  const dropCustomFolder = (targetId: string) => {
    if (!draggedFolderId || draggedFolderId === targetId) return;
    const ids = customMailboxes.map((m) => m.id);
    const fromIdx = ids.indexOf(draggedFolderId);
    const toIdx = ids.indexOf(targetId);
    if (fromIdx < 0 || toIdx < 0) return;
    const next = [...ids];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    onReorderFolders(next);
  };

  const renderSidebarBody = (onCloseDrawer?: () => void) => (
    <>
      <div className="flex items-center justify-between px-3 py-3 border-b">
        <BrandMark appName={config.app_name} logoUrl={config.logo_url} />
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            onClick={onToggleTheme}
            title={isDark ? "Switch to light mode" : "Switch to dark mode"}
          >
            {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </Button>
          {onCloseDrawer && (
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 lg:hidden"
              onClick={onCloseDrawer}
              title="Close menu"
            >
              <X className="h-4 w-4" />
            </Button>
          )}
        </div>
      </div>

      <div className="p-3 space-y-2.5">
        <AccountSwitcher
          accounts={accounts}
          currentSlot={slotIndex}
          onNavigateDone={onCloseDrawer}
        />
        <Button
          className="w-full justify-start gap-2"
          onClick={() => {
            onOpenCompose();
            onCloseDrawer?.();
          }}
          title="Compose (c)"
        >
          <PenSquare className="h-4 w-4" />
          Compose
        </Button>
      </div>

      <nav className="flex-1 overflow-y-auto px-2 py-1 space-y-0.5">
        {mailboxesLoading ? (
          <div className="space-y-1.5 px-2 py-2">
            {Array.from({ length: 5 }).map((_, idx) => (
              <div
                key={idx}
                className="h-8 rounded-md bg-muted/60 animate-pulse"
              />
            ))}
          </div>
        ) : (
          <>
            {systemMailboxes.map((mb) => {
              const Icon = roleIcon(mb.role);
              const hash = mailboxHashPrefix(mb);
              const isSelected = activeMailbox?.id === mb.id;

              return (
                <button
                  key={mb.id}
                  type="button"
                  onClick={() => {
                    onNavigateMailbox(hash);
                    onCloseDrawer?.();
                  }}
                  className={cn(
                    "flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-sm transition-colors cursor-pointer",
                    isSelected
                      ? "bg-accent text-accent-foreground font-medium"
                      : "text-muted-foreground hover:bg-accent/60 hover:text-foreground"
                  )}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{mb.name}</span>
                  </span>
                  {mb.unreadEmails > 0 && (
                    <Badge
                      variant="secondary"
                      className="ml-2 h-5 px-1.5 text-[11px]"
                    >
                      {mb.unreadEmails}
                    </Badge>
                  )}
                </button>
              );
            })}

            <div className="pt-3 mt-2 border-t">
              <div className="flex items-center justify-between px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                <span>Folders / Labels</span>
                <div className="flex items-center gap-0.5">
                  {customMailboxes.length > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setFolderSearchOpen((v) => {
                            if (v) setFolderSearchQuery("");
                            return !v;
                          });
                        }}
                        title="Filter folders"
                        className={cn(
                          "rounded p-0.5 hover:bg-accent hover:text-foreground cursor-pointer",
                          (folderSearchOpen || isFilteringFolders) &&
                            "text-primary"
                        )}
                      >
                        <Search className="h-3.5 w-3.5" />
                      </button>
                      {customMailboxes.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setFolderReorderMode((v) => !v)}
                          title="Reorder folders"
                          className={cn(
                            "rounded p-0.5 hover:bg-accent hover:text-foreground cursor-pointer",
                            folderReorderMode && "text-primary bg-accent"
                          )}
                        >
                          <ArrowUpDown className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </>
                  )}
                  <button
                    type="button"
                    onClick={onCreateFolder}
                    title="Create folder / label"
                    className="rounded p-0.5 hover:bg-accent hover:text-foreground cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              {(folderSearchOpen || customMailboxes.length >= 4) && (
                <div className="relative px-2 pb-1.5">
                  <Search className="absolute left-4 top-2 h-3 w-3 text-muted-foreground pointer-events-none" />
                  <Input
                    value={folderSearchQuery}
                    onChange={(e) => setFolderSearchQuery(e.target.value)}
                    placeholder="Filter folders..."
                    className="h-7 pl-6 pr-6 text-xs"
                  />
                  {folderSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setFolderSearchQuery("")}
                      className="absolute right-3.5 top-1.5 text-muted-foreground hover:text-foreground cursor-pointer"
                      title="Clear folder filter"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              )}
              {customMailboxes.length === 0 ? (
                <p className="px-2.5 py-1 text-xs text-muted-foreground/70">
                  No custom folders yet
                </p>
              ) : filteredCustomMailboxes.length === 0 ? (
                <p className="px-2.5 py-1 text-xs text-muted-foreground/70">
                  No matching folders
                </p>
              ) : (
                filteredCustomMailboxes.map((mb, idx) => {
                  const hash = mailboxHashPrefix(mb);
                  const isSelected = activeMailbox?.id === mb.id;
                  const canReorder =
                    !isFilteringFolders && customMailboxes.length > 1;
                  return (
                    <div
                      key={mb.id}
                      draggable={canReorder}
                      onDragStart={(e) => {
                        if (!canReorder) return;
                        setDraggedFolderId(mb.id);
                        e.dataTransfer.effectAllowed = "move";
                      }}
                      onDragOver={(e) => {
                        if (
                          !canReorder ||
                          !draggedFolderId ||
                          draggedFolderId === mb.id
                        ) {
                          return;
                        }
                        e.preventDefault();
                        setDragOverFolderId(mb.id);
                      }}
                      onDragLeave={() => {
                        if (dragOverFolderId === mb.id)
                          setDragOverFolderId(null);
                      }}
                      onDrop={(e) => {
                        if (!canReorder) return;
                        e.preventDefault();
                        dropCustomFolder(mb.id);
                        setDraggedFolderId(null);
                        setDragOverFolderId(null);
                      }}
                      onDragEnd={() => {
                        setDraggedFolderId(null);
                        setDragOverFolderId(null);
                      }}
                      className={cn(
                        "group flex w-full items-center justify-between rounded-md px-2 py-1.5 text-sm transition-colors",
                        isSelected
                          ? "bg-accent text-accent-foreground font-medium"
                          : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
                        dragOverFolderId === mb.id && "border-t-2 border-primary",
                        draggedFolderId === mb.id && "opacity-50"
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onNavigateMailbox(hash);
                          onCloseDrawer?.();
                        }}
                        className="flex flex-1 items-center gap-2 min-w-0 text-left cursor-pointer"
                      >
                        {canReorder && (
                          <GripVertical
                            className={cn(
                              "h-3 w-3 shrink-0 text-muted-foreground/50 cursor-grab",
                              folderReorderMode
                                ? "opacity-100"
                                : "opacity-0 group-hover:opacity-100"
                            )}
                          />
                        )}
                        <Tag className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{mb.name}</span>
                      </button>
                      <div className="flex items-center gap-0.5 shrink-0">
                        {canReorder && (
                          <>
                            <button
                              type="button"
                              title="Move folder up"
                              disabled={idx === 0}
                              onClick={(e) => {
                                e.stopPropagation();
                                moveCustomFolder(mb.id, -1);
                              }}
                              className={cn(
                                "rounded p-0.5 text-muted-foreground hover:text-foreground disabled:opacity-30 cursor-pointer",
                                folderReorderMode
                                  ? "inline-flex"
                                  : "hidden group-hover:inline-flex group-focus-within:inline-flex"
                              )}
                            >
                              <ChevronUp className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              title="Move folder down"
                              disabled={
                                idx === filteredCustomMailboxes.length - 1
                              }
                              onClick={(e) => {
                                e.stopPropagation();
                                moveCustomFolder(mb.id, 1);
                              }}
                              className={cn(
                                "rounded p-0.5 text-muted-foreground hover:text-foreground disabled:opacity-30 cursor-pointer",
                                folderReorderMode
                                  ? "inline-flex"
                                  : "hidden group-hover:inline-flex group-focus-within:inline-flex"
                              )}
                            >
                              <ChevronDown className="h-3 w-3" />
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          title="Rename folder"
                          onClick={(e) => {
                            e.stopPropagation();
                            onRenameFolder(mb);
                          }}
                          className="hidden group-hover:inline-flex rounded p-0.5 text-muted-foreground hover:text-foreground cursor-pointer"
                        >
                          <Pencil className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          title="Delete folder"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteFolder(mb);
                          }}
                          className="hidden group-hover:inline-flex rounded p-0.5 text-muted-foreground hover:text-destructive cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                        {mb.unreadEmails > 0 && (
                          <Badge
                            variant="secondary"
                            className="ml-1 h-5 px-1.5 text-[11px]"
                          >
                            {mb.unreadEmails}
                          </Badge>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </>
        )}
      </nav>

      <div className="border-t p-3 space-y-2.5 text-xs">
        {quota && (
          <div className="space-y-1">
            <div className="flex justify-between text-muted-foreground">
              <span>Storage</span>
              <span>
                {formatBytes(quota.used)}
                {quota.limit ? ` / ${formatBytes(quota.limit)}` : ""}
              </span>
            </div>
            {quota.limit && quota.limit > 0 && (
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                <div
                  className="h-full bg-primary transition-all"
                  style={{
                    width: `${Math.min(100, (quota.used / quota.limit) * 100)}%`,
                  }}
                />
              </div>
            )}
          </div>
        )}

        {config.admin_panel_url && (
          <a
            href={config.admin_panel_url}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-between rounded-md px-2 py-1.5 text-muted-foreground hover:bg-accent hover:text-foreground transition-colors"
          >
            <span>Mail Admin</span>
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        )}

        <DisplayPrefsPopover />

        <button
          type="button"
          onClick={() => {
            onOpenShortcuts();
            onCloseDrawer?.();
          }}
          className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-muted-foreground hover:bg-accent hover:text-foreground transition-colors cursor-pointer"
        >
          <span>Shortcuts</span>
          <Keyboard className="h-3.5 w-3.5" />
        </button>
      </div>
    </>
  );

  return (
    <>
      {mobileDrawerOpen && (
        <div
          className="fixed inset-0 z-50 flex lg:hidden bg-black/50"
          onClick={onCloseMobileDrawer}
        >
          <aside
            className="flex h-full w-72 max-w-[85vw] flex-col border-r bg-card shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {renderSidebarBody(onCloseMobileDrawer)}
          </aside>
        </div>
      )}

      <aside className="hidden lg:flex w-60 shrink-0 flex-col border-r bg-card/50">
        {renderSidebarBody()}
      </aside>
    </>
  );
}
