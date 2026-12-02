import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Menu, PenSquare, RefreshCw, WifiOff, X } from "lucide-react";
import { ComposeDialog } from "@/components/ComposeDialog";
import type { ComposerInitialData } from "@/components/ComposerForm";
import { ConversationPane, type ReplyMode } from "@/components/ConversationPane";
import { FolderDialogs, type FolderModalState } from "@/components/FolderDialogs";
import { MailSidebar } from "@/components/MailSidebar";
import { ShortcutsDialog } from "@/components/ShortcutsDialog";
import { ThreadListPane } from "@/components/ThreadListPane";
import { Button } from "@/components/ui/button";
import { useJmapEvents } from "@/hooks/useJmapEvents";
import { useMailShortcuts } from "@/hooks/useMailShortcuts";
import {
  ApiError,
  createMailbox,
  deleteMailbox,
  fetchIdentities,
  fetchMailboxes,
  fetchThreadDetail,
  fetchThreads,
  getBlobUrl,
  postAction,
  renameMailbox,
  reorderMailboxes,
  type MailActionType,
  type MailboxItem,
  type PublicConfig,
  type SessionAccount,
  type ThreadMessage,
  type ThreadSummary,
} from "@/lib/api";
import { hydrateCidImagesForEditor } from "@/lib/composeHelpers";
import {
  findInboxMailbox,
  isThreadArchivedContext,
} from "@/lib/mailActions";
import {
  loadFolderOrder,
  mailboxHashPrefix,
  parseHashRoute,
  saveFolderOrder,
} from "@/lib/mailRoutes";
import {
  applyTheme,
  loadTheme,
  resolveDefaultAccountSlot,
  saveLastAccount,
  saveTheme,
} from "@/lib/preferences";
import { parseSearchQuery } from "@/lib/searchParser";

interface MailShellPageProps {
  config: PublicConfig;
  accounts: SessionAccount[];
}

export function MailShellPage({ config, accounts }: MailShellPageProps) {
  const { slot } = useParams<{ slot: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const slotIndex = Number.parseInt(slot ?? "0", 10);
  const accountExists = accounts.some((a) => a.slot_index === slotIndex);

  const [isDark, setIsDark] = useState(() => loadTheme() === "dark");
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [hasAttachment, setHasAttachment] = useState(false);
  const [largeOnly, setLargeOnly] = useState(false);
  const [extraThreads, setExtraThreads] = useState<ThreadSummary[]>([]);
  const [loadingMore, setLoadingMore] = useState(false);

  const [composeState, setComposeState] = useState<{
    open: boolean;
    key: string;
    initial: ComposerInitialData;
  } | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [folderModal, setFolderModal] = useState<FolderModalState>(null);
  const [folderBusy, setFolderBusy] = useState(false);
  const [folderError, setFolderError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [inlineModeRequest, setInlineModeRequest] = useState<{
    mode: ReplyMode;
    nonce: number;
  } | null>(null);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const autoOpenedDraftRef = useRef<string | null>(null);

  // Debounce search query
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const toggleTheme = () => {
    const next = !isDark;
    const mode = next ? "dark" : "light";
    setIsDark(next);
    applyTheme(mode);
    saveTheme(mode);
  };

  useEffect(() => {
    if (accounts.length === 0) {
      navigate("/login", { replace: true });
      return;
    }
    if (!accountExists) {
      const targetSlot =
        resolveDefaultAccountSlot(accounts) ?? accounts[0].slot_index;
      navigate(`/u/${targetSlot}/#inbox`, { replace: true });
      return;
    }
    const activeAcc = accounts.find((a) => a.slot_index === slotIndex);
    if (activeAcc) {
      saveLastAccount({
        slotIndex: activeAcc.slot_index,
        email: activeAcc.email,
      });
    }
  }, [accounts, accountExists, slotIndex, navigate]);

  useJmapEvents(slotIndex, accountExists);

  const { viewKey, threadId } = useMemo(
    () => parseHashRoute(location.hash || "#inbox"),
    [location.hash]
  );

  const mailboxesQuery = useQuery({
    queryKey: ["mailboxes", slotIndex],
    queryFn: () => fetchMailboxes(slotIndex),
    enabled: accountExists,
    retry: (failureCount, err) => {
      if (err instanceof ApiError && err.status === 401) return false;
      return failureCount < 2;
    },
    refetchInterval: 60_000,
  });

  const mailboxes = mailboxesQuery.data?.mailboxes ?? [];
  const quota = mailboxesQuery.data?.quota ?? null;

  const identitiesQuery = useQuery({
    queryKey: ["identities", slotIndex],
    queryFn: () => fetchIdentities(slotIndex),
    enabled: accountExists,
    staleTime: 5 * 60_000,
  });
  const identities = identitiesQuery.data ?? [];

  const currentAccount = accounts.find((a) => a.slot_index === slotIndex);
  const ownEmails = useMemo(() => {
    const set = new Set<string>();
    if (currentAccount?.email) set.add(currentAccount.email.toLowerCase());
    for (const id of identities) {
      if (id.email) set.add(id.email.toLowerCase());
    }
    return Array.from(set);
  }, [currentAccount, identities]);

  const activeMailbox = useMemo(() => {
    if (mailboxes.length === 0) return null;
    if (viewKey.startsWith("folder/")) {
      const id = decodeURIComponent(viewKey.slice("folder/".length));
      return mailboxes.find((m) => m.id === id) ?? mailboxes[0];
    }
    return (
      mailboxes.find((m) => m.role === viewKey) ??
      mailboxes.find((m) => m.role === "inbox") ??
      mailboxes[0]
    );
  }, [mailboxes, viewKey]);

  const parsedSearch = useMemo(
    () => parseSearchQuery(debouncedSearch),
    [debouncedSearch]
  );

  const buildThreadFetchParams = (position: number) => {
    const scope = parsedSearch.scope ?? "mailbox";
    return {
      mailboxId: scope === "all" ? undefined : activeMailbox?.id,
      q: parsedSearch.q || undefined,
      from: parsedSearch.from,
      to: parsedSearch.to,
      subject: parsedSearch.subject,
      before: parsedSearch.before,
      after: parsedSearch.after,
      unreadOnly: unreadOnly || Boolean(parsedSearch.unreadOnly),
      readOnly: !unreadOnly && Boolean(parsedSearch.readOnly),
      starredOnly: Boolean(parsedSearch.starredOnly),
      hasAttachment: hasAttachment || Boolean(parsedSearch.hasAttachment),
      minSize:
        parsedSearch.minSize ?? (largeOnly ? 5 * 1024 * 1024 : undefined),
      maxSize: parsedSearch.maxSize,
      scope,
      position,
      limit: 30,
    };
  };

  const threadsQuery = useQuery({
    queryKey: [
      "threads",
      slotIndex,
      activeMailbox?.id ?? "",
      debouncedSearch,
      unreadOnly,
      hasAttachment,
      largeOnly,
    ],
    queryFn: () => fetchThreads(slotIndex, buildThreadFetchParams(0)),
    enabled:
      accountExists &&
      (Boolean(activeMailbox) || parsedSearch.scope === "all" || Boolean(debouncedSearch.trim())),
    retry: (failureCount, err) => {
      if (err instanceof ApiError && err.status === 401) return false;
      return failureCount < 2;
    },
  });

  // Reset pagination extras when query changes
  useEffect(() => {
    setExtraThreads([]);
  }, [slotIndex, activeMailbox?.id, debouncedSearch, unreadOnly, hasAttachment, largeOnly]);

  const allThreads = useMemo(() => {
    const base = threadsQuery.data?.threads ?? [];
    if (extraThreads.length === 0) return base;
    const seen = new Set(base.map((t) => t.threadId));
    return [...base, ...extraThreads.filter((t) => !seen.has(t.threadId))];
  }, [threadsQuery.data, extraThreads]);

  const threadDetailQuery = useQuery({
    queryKey: ["thread", slotIndex, threadId],
    queryFn: () => fetchThreadDetail(slotIndex, threadId!),
    enabled: accountExists && Boolean(threadId),
  });

  // Auto-mark unread non-draft messages as read when opened (with immediate optimistic cache update)
  const markedReadRef = useRef<Set<string>>(new Set());
  const skipAutoReadThreadRef = useRef<string | null>(null);
  useEffect(() => {
    skipAutoReadThreadRef.current = null;
  }, [threadId]);
  useEffect(() => {
    if (!threadDetailQuery.data || !threadId) return;
    if (skipAutoReadThreadRef.current === threadId) return;
    const unreadEmailIds = threadDetailQuery.data.messages
      .filter((m) => !m.keywords["$seen"] && !m.keywords["$draft"])
      .map((m) => m.id);
    if (unreadEmailIds.length === 0) return;

    const dedupeKey = `${threadId}:${unreadEmailIds.join(",")}`;
    if (markedReadRef.current.has(dedupeKey)) return;
    markedReadRef.current.add(dedupeKey);

    // Immediate optimistic update on thread list, mailboxes, and multi-account unread badges
    queryClient.setQueriesData<{ threads: ThreadSummary[]; total: number; position: number; limit: number; hasMore: boolean }>(
      { queryKey: ["threads", slotIndex] },
      (old) => {
        if (!old) return old;
        return {
          ...old,
          threads: old.threads.map((t) =>
            t.threadId === threadId ? { ...t, unreadCount: 0 } : t
          ),
        };
      }
    );

    if (activeMailbox) {
      queryClient.setQueryData<{ mailboxes: MailboxItem[]; quota: unknown }>(
        ["mailboxes", slotIndex],
        (old) => {
          if (!old) return old;
          return {
            ...old,
            mailboxes: old.mailboxes.map((m) =>
              m.id === activeMailbox.id
                ? {
                    ...m,
                    unreadEmails: Math.max(0, m.unreadEmails - unreadEmailIds.length),
                    unreadThreads: Math.max(0, m.unreadThreads - 1),
                  }
                : m
            ),
          };
        }
      );
    }

    postAction(slotIndex, {
      action: "mark_read",
      emailIds: unreadEmailIds,
    }).finally(() => {
      void queryClient.invalidateQueries({ queryKey: ["mailboxes", slotIndex] });
      void queryClient.invalidateQueries({ queryKey: ["threads", slotIndex] });
      void queryClient.invalidateQueries({ queryKey: ["accounts-unread"] });
    });
  }, [threadDetailQuery.data, threadId, slotIndex, activeMailbox, queryClient]);

  const isMailServerDown =
    (mailboxesQuery.error instanceof ApiError &&
      mailboxesQuery.error.code === "mail_server_unavailable") ||
    (threadsQuery.error instanceof ApiError &&
      threadsQuery.error.code === "mail_server_unavailable");

  const handleSelectThread = (id: string) => {
    const prefix = activeMailbox ? mailboxHashPrefix(activeMailbox) : `#${viewKey}`;
    navigate(`/u/${slotIndex}/${prefix}/${encodeURIComponent(id)}`);
  };

  const handleBackToList = () => {
    const prefix = activeMailbox ? mailboxHashPrefix(activeMailbox) : `#${viewKey}`;
    navigate(`/u/${slotIndex}/${prefix}`);
  };

  const invalidateMailQueries = () => {
    void queryClient.invalidateQueries({ queryKey: ["mailboxes", slotIndex] });
    void queryClient.invalidateQueries({ queryKey: ["threads", slotIndex] });
    if (threadId) {
      void queryClient.invalidateQueries({
        queryKey: ["thread", slotIndex, threadId],
      });
    }
  };

  const openNewCompose = () => {
    const defaultId = identities[0];
    const sigHtml = defaultId?.htmlSignature
      ? `<br><br>${defaultId.htmlSignature}`
      : "";
    setComposeState({
      open: true,
      key: `new-${Date.now()}`,
      initial: {
        identityId: defaultId?.id,
        to: [],
        cc: [],
        bcc: [],
        subject: "",
        htmlBody: sigHtml,
        attachments: [],
      },
    });
  };

  const openDraftInCompose = (msg: ThreadMessage) => {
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
        getBlobUrl(slotIndex, part.blobId, {
          name: part.name,
          type: part.type,
          inline: true,
        })
    );
    setComposeState({
      open: true,
      key: `draft-${msg.id}-${Date.now()}`,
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
      },
    });
  };

  // Auto-open draft in ComposeDialog when selecting a thread in #drafts
  useEffect(() => {
    if (
      activeMailbox?.role === "drafts" &&
      threadId &&
      threadDetailQuery.data &&
      autoOpenedDraftRef.current !== threadId
    ) {
      const draftMsg = threadDetailQuery.data.messages.find(
        (m) => m.keywords["$draft"]
      );
      if (draftMsg) {
        autoOpenedDraftRef.current = threadId;
        openDraftInCompose(draftMsg);
      }
    }
    if (!threadId) {
      autoOpenedDraftRef.current = null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeMailbox?.role, threadId, threadDetailQuery.data]);

  const handleRunAction = async (
    action: MailActionType,
    threadIds: string[],
    mailboxId?: string,
    targetMailboxId?: string
  ) => {
    setActionError(null);
    if (action === "mark_unread" && threadId && threadIds.includes(threadId)) {
      skipAutoReadThreadRef.current = threadId;
    }
    try {
      await postAction(slotIndex, {
        action,
        threadIds,
        mailboxId,
        targetMailboxId,
      });
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : "Failed to complete action."
      );
      return;
    }
    if (
      threadId &&
      threadIds.includes(threadId) &&
      (action === "archive" ||
        action === "trash" ||
        action === "spam" ||
        action === "delete_forever" ||
        action === "move")
    ) {
      handleBackToList();
    }
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["mailboxes", slotIndex] }),
      queryClient.invalidateQueries({ queryKey: ["threads", slotIndex] }),
      queryClient.invalidateQueries({ queryKey: ["accounts-unread"] }),
      threadId
        ? queryClient.invalidateQueries({ queryKey: ["thread", slotIndex, threadId] })
        : Promise.resolve(),
    ]);
  };

  const handleRunEmailAction = async (
    action: MailActionType,
    emailIds: string[],
    targetMailboxId?: string
  ) => {
    setActionError(null);
    if (action === "mark_unread" && threadId) {
      skipAutoReadThreadRef.current = threadId;
    }
    try {
      await postAction(slotIndex, {
        action,
        emailIds,
        targetMailboxId,
      });
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : "Failed to complete action."
      );
      return;
    }

    const currentMessages = threadDetailQuery.data?.messages ?? [];
    const remainingMessages = currentMessages.filter(
      (m) => !emailIds.includes(m.id)
    );
    const removesFromThread =
      action === "trash" ||
      action === "delete_forever" ||
      action === "spam" ||
      action === "move";
    if (threadId && removesFromThread && remainingMessages.length === 0) {
      handleBackToList();
    }

    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["mailboxes", slotIndex] }),
      queryClient.invalidateQueries({ queryKey: ["threads", slotIndex] }),
      queryClient.invalidateQueries({ queryKey: ["accounts-unread"] }),
      threadId
        ? queryClient.invalidateQueries({
            queryKey: ["thread", slotIndex, threadId],
          })
        : Promise.resolve(),
    ]);
  };

  const handleFolderModalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!folderModal) return;
    setFolderBusy(true);
    setFolderError(null);
    try {
      if (folderModal.mode === "create") {
        await createMailbox(slotIndex, folderModal.name);
      } else if (folderModal.mode === "rename") {
        await renameMailbox(slotIndex, folderModal.mailbox.id, folderModal.name);
      } else if (folderModal.mode === "delete") {
        await deleteMailbox(slotIndex, folderModal.mailbox.id);
        if (activeMailbox?.id === folderModal.mailbox.id) {
          navigate(`/u/${slotIndex}/#inbox`);
        }
      }
      await queryClient.invalidateQueries({ queryKey: ["mailboxes", slotIndex] });
      setFolderModal(null);
    } catch (err) {
      setFolderError(
        err instanceof ApiError ? err.message : "Folder operation failed."
      );
    } finally {
      setFolderBusy(false);
    }
  };

  const handleLoadMore = async () => {
    if (loadingMore) return;
    setLoadingMore(true);
    try {
      const nextPage = await fetchThreads(
        slotIndex,
        buildThreadFetchParams(allThreads.length)
      );
      setExtraThreads((prev) => [...prev, ...nextPage.threads]);
    } finally {
      setLoadingMore(false);
    }
  };

  if (!accountExists) {
    return null;
  }

  useMailShortcuts({
    enabled: accountExists,
    onCompose: openNewCompose,
    onFocusSearch: () => searchInputRef.current?.focus(),
    onNextThread: () => {
      if (allThreads.length === 0) return;
      const idx = allThreads.findIndex((t) => t.threadId === threadId);
      const next = idx === -1 ? 0 : Math.min(allThreads.length - 1, idx + 1);
      handleSelectThread(allThreads[next].threadId);
    },
    onPrevThread: () => {
      if (allThreads.length === 0) return;
      const idx = allThreads.findIndex((t) => t.threadId === threadId);
      const prev = idx <= 0 ? 0 : idx - 1;
      handleSelectThread(allThreads[prev].threadId);
    },
    onArchive: () => {
      if (!threadId) return;
      const inboxMb = findInboxMailbox(mailboxes);
      const isArchived = isThreadArchivedContext(
        activeMailbox,
        threadDetailQuery.data?.mailboxIds ?? [],
        mailboxes
      );
      if (isArchived && inboxMb) {
        void handleRunAction("move", [threadId], undefined, inboxMb.id);
      } else {
        void handleRunAction("archive", [threadId]);
      }
    },
    onTrash: () => {
      if (threadId) void handleRunAction("trash", [threadId]);
    },
    onReply: () => {
      if (threadId) {
        setInlineModeRequest({ mode: "reply", nonce: Date.now() });
      }
    },
    onReplyAll: () => {
      if (threadId) {
        setInlineModeRequest({ mode: "replyAll", nonce: Date.now() });
      }
    },
    onForward: () => {
      if (threadId) {
        setInlineModeRequest({ mode: "forward", nonce: Date.now() });
      }
    },
    onEscape: () => {
      if (mobileDrawerOpen) {
        setMobileDrawerOpen(false);
      } else if (folderModal) {
        setFolderModal(null);
      } else if (shortcutsOpen) {
        setShortcutsOpen(false);
      } else if (composeState?.open) {
        setComposeState((prev) => (prev ? { ...prev, open: false } : null));
      } else if (threadId) {
        handleBackToList();
      }
    },
    onToggleHelp: () => setShortcutsOpen((v) => !v),
  });

  const systemMailboxes = mailboxes.filter((m) => Boolean(m.role));
  const customMailboxes = useMemo(() => {
    const rawCustom = mailboxes.filter((m) => !m.role);
    const savedOrder = loadFolderOrder(currentAccount?.jmap_account_id);
    if (savedOrder.length === 0) return rawCustom;
    const rank = new Map(savedOrder.map((id, idx) => [id, idx]));
    return [...rawCustom].sort((a, b) => {
      const ra = rank.get(a.id);
      const rb = rank.get(b.id);
      if (ra !== undefined && rb !== undefined) return ra - rb;
      if (ra !== undefined) return -1;
      if (rb !== undefined) return 1;
      return a.sortOrder - b.sortOrder || a.name.localeCompare(b.name);
    });
  }, [mailboxes, currentAccount?.jmap_account_id]);

  const handleReorderFolders = (newOrderedIds: string[]) => {
    saveFolderOrder(currentAccount?.jmap_account_id, newOrderedIds);
    const rank = new Map(newOrderedIds.map((id, idx) => [id, idx]));
    queryClient.setQueryData<{ mailboxes: MailboxItem[]; quota: unknown }>(
      ["mailboxes", slotIndex],
      (old) => {
        if (!old) return old;
        const nextMailboxes = old.mailboxes.map((m) => {
          const idx = rank.get(m.id);
          return idx !== undefined ? { ...m, sortOrder: 100 + idx * 10 } : m;
        });
        return { ...old, mailboxes: nextMailboxes };
      }
    );
    void reorderMailboxes(slotIndex, newOrderedIds).catch(() => {});
  };

  return (
    <div className="flex h-screen flex-col bg-background text-foreground overflow-hidden">
      {/* Mobile Top Bar */}
      <header className="flex lg:hidden items-center justify-between border-b bg-card/80 px-3 py-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8 shrink-0"
            onClick={() => setMobileDrawerOpen(true)}
            title="Open folders & accounts"
          >
            <Menu className="h-4 w-4" />
          </Button>
          <span className="truncate text-sm font-semibold">
            {activeMailbox?.name ?? config.app_name}
          </span>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-8 w-8 shrink-0"
          onClick={openNewCompose}
          title="Compose"
        >
          <PenSquare className="h-4 w-4" />
        </Button>
      </header>

      {isMailServerDown && (
        <div className="flex items-center justify-between border-b border-amber-500/30 bg-amber-500/10 px-4 py-1.5 text-xs text-amber-600 dark:text-amber-300">
          <div className="flex items-center gap-2">
            <WifiOff className="h-3.5 w-3.5 shrink-0" />
            <span>Mail server temporarily unreachable — retrying automatically...</span>
          </div>
          <Button
            variant="ghost"
            size="sm"
            className="h-6 px-2 text-xs"
            onClick={() => {
              mailboxesQuery.refetch();
              threadsQuery.refetch();
            }}
          >
            <RefreshCw className="h-3 w-3" />
            Retry
          </Button>
        </div>
      )}

      {actionError && (
        <div className="flex items-center justify-between border-b border-destructive/30 bg-destructive/10 px-4 py-1.5 text-xs text-destructive">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span>{actionError}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="rounded p-0.5 hover:bg-destructive/15 cursor-pointer"
            title="Dismiss"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <div className="flex flex-1 min-h-0">
        {/* Pane 1: Desktop Sidebar & Mobile Drawer */}
        <MailSidebar
          config={config}
          accounts={accounts}
          slotIndex={slotIndex}
          isDark={isDark}
          onToggleTheme={toggleTheme}
          mailboxesLoading={mailboxesQuery.isLoading}
          systemMailboxes={systemMailboxes}
          customMailboxes={customMailboxes}
          activeMailbox={activeMailbox}
          quota={quota}
          mobileDrawerOpen={mobileDrawerOpen}
          onCloseMobileDrawer={() => setMobileDrawerOpen(false)}
          onNavigateMailbox={(hash) => navigate(`/u/${slotIndex}/${hash}`)}
          onOpenCompose={openNewCompose}
          onCreateFolder={() => {
            setFolderError(null);
            setFolderModal({ mode: "create", name: "" });
          }}
          onRenameFolder={(mb) => {
            setFolderError(null);
            setFolderModal({ mode: "rename", mailbox: mb, name: mb.name });
          }}
          onDeleteFolder={(mb) => {
            setFolderError(null);
            setFolderModal({ mode: "delete", mailbox: mb });
          }}
          onReorderFolders={handleReorderFolders}
          onOpenShortcuts={() => setShortcutsOpen(true)}
        />

        {/* Pane 2: Thread List */}
        <ThreadListPane
          mailboxes={mailboxes}
          activeMailbox={activeMailbox}
          threads={allThreads}
          total={threadsQuery.data?.total ?? 0}
          hasMore={
            Boolean(threadsQuery.data?.hasMore) &&
            allThreads.length < (threadsQuery.data?.total ?? 0)
          }
          isLoading={threadsQuery.isLoading}
          isFetching={threadsQuery.isFetching}
          isFetchingMore={loadingMore}
          selectedThreadId={threadId}
          searchQuery={searchInput}
          onSearchChange={setSearchInput}
          searchInputRef={searchInputRef}
          unreadOnly={unreadOnly}
          onToggleUnreadOnly={() => setUnreadOnly((v) => !v)}
          hasAttachment={hasAttachment}
          onToggleHasAttachment={() => setHasAttachment((v) => !v)}
          largeOnly={largeOnly}
          onToggleLargeOnly={() => setLargeOnly((v) => !v)}
          onSelectThread={handleSelectThread}
          onRefresh={() => threadsQuery.refetch()}
          onLoadMore={handleLoadMore}
          onRunAction={handleRunAction}
        />

        {/* Pane 3: Conversation View */}
        <ConversationPane
          slot={slotIndex}
          threadId={threadId}
          detail={threadDetailQuery.data}
          isLoading={threadDetailQuery.isLoading}
          mailboxes={mailboxes}
          activeMailbox={activeMailbox}
          identities={identities}
          identitiesLoading={identitiesQuery.isLoading}
          identitiesError={
            identitiesQuery.isError
              ? identitiesQuery.error instanceof Error
                ? identitiesQuery.error.message
                : "Failed to load sender identity"
              : null
          }
          onRetryIdentities={() => void identitiesQuery.refetch()}
          ownEmails={ownEmails}
          maxUploadMb={config.max_upload_mb}
          inlineModeRequest={inlineModeRequest}
          onBack={handleBackToList}
          onRunAction={handleRunAction}
          onRunEmailAction={handleRunEmailAction}
          onSentOrDraftChanged={invalidateMailQueries}
          onResumeDraft={openDraftInCompose}
        />
      </div>

      {composeState && (
        <ComposeDialog
          key={composeState.key}
          open={composeState.open}
          slot={slotIndex}
          identities={identities}
          identitiesLoading={identitiesQuery.isLoading}
          identitiesError={
            identitiesQuery.isError
              ? identitiesQuery.error instanceof Error
                ? identitiesQuery.error.message
                : "Failed to load sender identity"
              : null
          }
          onRetryIdentities={() => void identitiesQuery.refetch()}
          maxUploadMb={config.max_upload_mb}
          initial={composeState.initial}
          onClose={() =>
            setComposeState((prev) => (prev ? { ...prev, open: false } : null))
          }
          onSent={() => {
            setComposeState(null);
            invalidateMailQueries();
          }}
          onDiscard={() => {
            setComposeState(null);
            invalidateMailQueries();
          }}
          onDraftSaved={() => invalidateMailQueries()}
        />
      )}

      <FolderDialogs
        folderModal={folderModal}
        folderBusy={folderBusy}
        folderError={folderError}
        onChangeModal={setFolderModal}
        onSubmit={handleFolderModalSubmit}
      />

      <ShortcutsDialog
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
      />
    </div>
  );
}
