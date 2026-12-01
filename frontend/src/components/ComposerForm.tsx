import { useCallback, useEffect, useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import {
  Loader2,
  Paperclip,
  Send,
  Trash2,
  X,
} from "lucide-react";
import {
  ComposerToolbar,
  type BlockStyleTag,
  type FontSizeOption,
} from "@/components/ComposerToolbar";
import { RecipientInput } from "@/components/RecipientInput";
import { Button } from "@/components/ui/button";
import {
  ApiError,
  deleteDraft,
  getBlobUrl,
  saveDraft,
  sendMessage,
  uploadBlob,
  type ComposeAttachment,
  type EmailAddress,
  type IdentityItem,
} from "@/lib/api";
import {
  buildOutgoingReplyHtml,
  sanitizeComposerHtml,
  serializeEditorHtmlForJmap,
} from "@/lib/composeHelpers";
import { cn, formatBytes } from "@/lib/utils";

export interface ComposerInitialData {
  draftId?: string;
  identityId?: string;
  to: EmailAddress[];
  cc: EmailAddress[];
  bcc: EmailAddress[];
  subject: string;
  htmlBody: string;
  quotedHtml?: string;
  inReplyTo?: string[];
  references?: string[];
  attachments: ComposeAttachment[];
  inlineAttachments?: ComposeAttachment[];
  showSubject?: boolean;
}

const INLINE_RASTER_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/gif",
  "image/webp",
]);

interface ComposerFormProps {
  slot: number;
  identities: IdentityItem[];
  identitiesLoading?: boolean;
  identitiesError?: string | null;
  onRetryIdentities?: () => void;
  maxUploadMb?: number;
  initial: ComposerInitialData;
  onSent: () => void;
  onDiscard: () => void;
  onDraftSaved?: (draftId: string) => void;
  onDraftIdChange?: (newDraftId: string, oldDraftId?: string) => void;
  compact?: boolean;
  fullscreen?: boolean;
}

interface UploadingFile {
  localId: string;
  name: string;
  size: number;
}

export function ComposerForm({
  slot,
  identities,
  identitiesLoading = false,
  identitiesError = null,
  onRetryIdentities,
  maxUploadMb = 25,
  initial,
  onSent,
  onDiscard,
  onDraftSaved,
  onDraftIdChange,
  compact = false,
  fullscreen = false,
}: ComposerFormProps) {
  const defaultIdentity =
    identities.find((i) => i.id === initial.identityId) ?? identities[0];

  const [identityId, setIdentityId] = useState(defaultIdentity?.id ?? "");
  const [draftId, setDraftId] = useState<string | undefined>(initial.draftId);
  const [to, setTo] = useState<EmailAddress[]>(initial.to);
  const [cc, setCc] = useState<EmailAddress[]>(initial.cc);
  const [bcc, setBcc] = useState<EmailAddress[]>(initial.bcc);
  const [showCc, setShowCc] = useState(initial.cc.length > 0);
  const [showBcc, setShowBcc] = useState(initial.bcc.length > 0);
  const [subject, setSubject] = useState(initial.subject);
  const [attachments, setAttachments] = useState<ComposeAttachment[]>(
    initial.attachments
  );
  const [inlineAttachments, setInlineAttachments] = useState<
    ComposeAttachment[]
  >(initial.inlineAttachments ?? []);
  const inlineAttachmentsRef = useRef<ComposeAttachment[]>(inlineAttachments);
  inlineAttachmentsRef.current = inlineAttachments;
  const [uploading, setUploading] = useState<UploadingFile[]>([]);
  const [uploadingInlineCount, setUploadingInlineCount] = useState(0);
  const [showQuote, setShowQuote] = useState(false);

  const [dirty, setDirty] = useState(false);
  const [draftStatus, setDraftStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const editorRef = useRef<HTMLDivElement>(null);
  const quoteRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const inlineImageInputRef = useRef<HTMLInputElement>(null);
  const isMountedRef = useRef(true);
  const sendingRef = useRef(false);
  const draftTimerRef = useRef<number | null>(null);
  const draftSeqRef = useRef(0);
  const savedRangeRef = useRef<Range | null>(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Initialize editor HTML once on mount (preserving data-cid & data-blob-id for hydrated inline images)
  useEffect(() => {
    if (editorRef.current) {
      editorRef.current.innerHTML = sanitizeComposerHtml(
        initial.htmlBody || "",
        true
      );
    }
    if (!identityId && identities.length > 0) {
      setIdentityId(identities[0].id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!identityId && identities.length > 0) {
      setIdentityId(identities[0].id);
    }
  }, [identities, identityId]);

  const buildCombinedBody = useCallback(() => {
    const mainHtml = editorRef.current?.innerHTML ?? "";
    const mainText = editorRef.current?.innerText ?? "";
    const quoteHtml = initial.quotedHtml
      ? quoteRef.current?.innerHTML ?? initial.quotedHtml
      : "";
    const quoteText = initial.quotedHtml
      ? quoteRef.current?.innerText ?? ""
      : "";

    const { htmlBody: cidMainHtml, activeInlineAttachments: mainInline } =
      serializeEditorHtmlForJmap(mainHtml, inlineAttachmentsRef.current);
    const sanitizedMain = sanitizeComposerHtml(cidMainHtml, false);

    let finalHtml = sanitizedMain;
    let activeInlineAttachments = mainInline;

    if (quoteHtml) {
      const { htmlBody: cidQuoteHtml, activeInlineAttachments: quoteInline } =
        serializeEditorHtmlForJmap(quoteHtml, inlineAttachmentsRef.current);
      const sanitizedQuote = sanitizeComposerHtml(cidQuoteHtml, false);
      finalHtml = buildOutgoingReplyHtml(sanitizedMain, sanitizedQuote);

      const seenCids = new Set(mainInline.map((a) => a.cid));
      activeInlineAttachments = [
        ...mainInline,
        ...quoteInline.filter((a) => !seenCids.has(a.cid)),
      ];
    }

    const quotedPlain = quoteText.trim()
      ? `\n\n${quoteText
          .trim()
          .split(/\r?\n/)
          .map((line) => `> ${line}`)
          .join("\n")}`
      : "";
    const combinedText = `${mainText.trim()}${quotedPlain}`.trim();

    return {
      htmlBody: finalHtml,
      textBody: combinedText || undefined,
      activeInlineAttachments,
    };
  }, [initial.quotedHtml]);

  const selectedIdentity =
    identities.find((i) => i.id === identityId) ?? identities[0];

  const fromAddresses: EmailAddress[] = selectedIdentity
    ? [
        {
          name: selectedIdentity.name || null,
          email: selectedIdentity.email,
        },
      ]
    : [];

  // Debounced auto-save draft (~2.5s)
  useEffect(() => {
    if (!dirty || sending || sendingRef.current) return;
    const seq = ++draftSeqRef.current;
    const timer = window.setTimeout(async () => {
      if (sendingRef.current || seq !== draftSeqRef.current) return;
      setDraftStatus("saving");
      try {
        const { htmlBody, textBody, activeInlineAttachments } =
          buildCombinedBody();
        const res = await saveDraft(slot, {
          draftId,
          identityId: identityId || undefined,
          from: fromAddresses,
          to,
          cc,
          bcc,
          subject,
          htmlBody,
          textBody,
          inReplyTo: initial.inReplyTo,
          references: initial.references,
          attachments: [...attachments, ...activeInlineAttachments],
        });
        if (!isMountedRef.current || sendingRef.current || seq !== draftSeqRef.current) return;
        const prevDraftId = draftId;
        setDraftId(res.draftId);
        setDirty(false);
        setDraftStatus("saved");
        onDraftIdChange?.(res.draftId, prevDraftId);
        onDraftSaved?.(res.draftId);
      } catch {
        if (!isMountedRef.current || sendingRef.current) return;
        setDraftStatus("error");
      }
    }, 2500);
    draftTimerRef.current = timer;

    return () => {
      window.clearTimeout(timer);
      if (draftTimerRef.current === timer) {
        draftTimerRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dirty, to, cc, bcc, subject, attachments, identityId, sending]);

  const markDirty = () => {
    setDirty(true);
    setErrorMsg(null);
  };

  const saveSelection = () => {
    const editor = editorRef.current;
    const sel = window.getSelection();
    if (!editor || !sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    if (editor.contains(range.commonAncestorContainer)) {
      savedRangeRef.current = range.cloneRange();
    }
  };

  const restoreSelection = () => {
    const editor = editorRef.current;
    if (!editor) return;
    editor.focus();
    const sel = window.getSelection();
    if (sel && savedRangeRef.current && editor.contains(savedRangeRef.current.commonAncestorContainer)) {
      sel.removeAllRanges();
      sel.addRange(savedRangeRef.current);
    }
  };

  const execFormat = (cmd: string, value?: string) => {
    restoreSelection();
    document.execCommand(cmd, false, value);
    saveSelection();
    markDirty();
  };

  const applyBlockStyle = (tag: BlockStyleTag) => {
    restoreSelection();
    document.execCommand("formatBlock", false, `<${tag}>`);
    saveSelection();
    markDirty();
  };

  const applyFontSize = (size: FontSizeOption) => {
    restoreSelection();
    const editor = editorRef.current;
    if (!editor) return;
    document.execCommand("styleWithCSS", false, "false");
    document.execCommand("fontSize", false, "7");
    const fonts = Array.from(editor.querySelectorAll('font[size="7"]'));
    for (const fontEl of fonts) {
      const span = document.createElement("span");
      span.style.fontSize = size;
      while (fontEl.firstChild) {
        span.appendChild(fontEl.firstChild);
      }
      fontEl.replaceWith(span);
    }
    saveSelection();
    markDirty();
  };

  const applyTextColor = (color: string | null) => {
    restoreSelection();
    if (color) {
      document.execCommand("styleWithCSS", false, "true");
      document.execCommand("foreColor", false, color);
    } else {
      document.execCommand("removeFormat");
    }
    saveSelection();
    markDirty();
  };

  const applyHighlightColor = (color: string | null) => {
    restoreSelection();
    document.execCommand("styleWithCSS", false, "true");
    document.execCommand("hiliteColor", false, color ?? "transparent");
    saveSelection();
    markDirty();
  };

  const handleInsertLink = () => {
    saveSelection();
    const url = window.prompt("Enter URL (https://...)");
    if (url && /^https?:\/\//i.test(url.trim())) {
      execFormat("createLink", url.trim());
    }
  };

  const handleFiles = async (files: FileList | File[]) => {
    const list = Array.from(files);
    if (list.length === 0) return;

    const maxBytes = maxUploadMb * 1024 * 1024;
    for (const file of list) {
      if (file.size > maxBytes) {
        setErrorMsg(
          `"${file.name}" (${formatBytes(file.size)}) exceeds the ${maxUploadMb} MB upload limit.`
        );
        continue;
      }

      const localId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      setUploading((prev) => [
        ...prev,
        { localId, name: file.name, size: file.size },
      ]);
      setErrorMsg(null);

      try {
        const uploaded = await uploadBlob(slot, file);
        if (!isMountedRef.current) return;
        setAttachments((prev) => [...prev, uploaded]);
        markDirty();
      } catch (err) {
        if (!isMountedRef.current) return;
        const msg =
          err instanceof ApiError
            ? err.message
            : `Failed to upload ${file.name}`;
        setErrorMsg(msg);
      } finally {
        if (isMountedRef.current) {
          setUploading((prev) => prev.filter((u) => u.localId !== localId));
        }
      }
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files?.length) {
      void handleFiles(e.dataTransfer.files);
    }
  };

  const insertImgElementAtCaret = (imgEl: HTMLImageElement) => {
    const editor = editorRef.current;
    if (!editor) return;
    editor.focus();
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0) {
      const range = sel.getRangeAt(0);
      if (editor.contains(range.commonAncestorContainer)) {
        range.deleteContents();
        range.insertNode(imgEl);
        range.setStartAfter(imgEl);
        range.collapse(true);
        sel.removeAllRanges();
        sel.addRange(range);
        return;
      }
    }
    editor.appendChild(imgEl);
  };

  const insertInlineImageFile = async (file: File) => {
    const mime = file.type.toLowerCase();
    if (!INLINE_RASTER_TYPES.has(mime)) {
      setErrorMsg("Inline images must be PNG, JPEG, GIF, or WebP.");
      return;
    }

    const maxBytes = maxUploadMb * 1024 * 1024;
    if (file.size > maxBytes) {
      setErrorMsg(
        `"${file.name || "image"}" (${formatBytes(file.size)}) exceeds the ${maxUploadMb} MB upload limit.`
      );
      return;
    }

    setUploadingInlineCount((c) => c + 1);
    setErrorMsg(null);
    try {
      const uploaded = await uploadBlob(slot, file);
      if (!isMountedRef.current) return;
      const cid = `img_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@inline`;
      const inlineAtt: ComposeAttachment = {
        ...uploaded,
        cid,
        disposition: "inline",
      };
      setInlineAttachments((prev) => [...prev, inlineAtt]);

      const imgEl = document.createElement("img");
      imgEl.src = getBlobUrl(slot, uploaded.blobId, {
        name: uploaded.name,
        type: uploaded.type,
        inline: true,
      });
      imgEl.setAttribute("data-cid", cid);
      imgEl.setAttribute("data-blob-id", uploaded.blobId);
      imgEl.alt = uploaded.name || "inline image";
      imgEl.style.maxWidth = "100%";
      imgEl.style.height = "auto";
      imgEl.style.borderRadius = "4px";
      imgEl.style.margin = "4px 0";

      insertImgElementAtCaret(imgEl);
      markDirty();
    } catch (err) {
      if (!isMountedRef.current) return;
      const msg =
        err instanceof ApiError ? err.message : "Failed to upload inline image.";
      setErrorMsg(msg);
    } finally {
      if (isMountedRef.current) {
        setUploadingInlineCount((c) => Math.max(0, c - 1));
      }
    }
  };

  const handleEditorPaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    const imageFiles: File[] = [];
    const items = e.clipboardData?.items;
    if (items) {
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.kind === "file" && item.type.toLowerCase().startsWith("image/")) {
          const f = item.getAsFile();
          if (f) imageFiles.push(f);
        }
      }
    }
    if (imageFiles.length === 0 && e.clipboardData?.files?.length) {
      for (let i = 0; i < e.clipboardData.files.length; i++) {
        const f = e.clipboardData.files[i];
        if (f.type.toLowerCase().startsWith("image/")) {
          imageFiles.push(f);
        }
      }
    }
    if (imageFiles.length > 0) {
      e.preventDefault();
      for (const file of imageFiles) {
        void insertInlineImageFile(file);
      }
    }
  };

  const handleSend = async () => {
    if (sending || sendingRef.current) return;
    if (uploading.length > 0 || uploadingInlineCount > 0) {
      setErrorMsg("Please wait for uploads to finish before sending.");
      return;
    }
    if (to.length === 0 && cc.length === 0 && bcc.length === 0) {
      setErrorMsg("Please add at least one recipient.");
      return;
    }
    if (!identityId) {
      setErrorMsg("No sender identity available.");
      return;
    }

    // Cancel any pending or in-flight auto-save draft before sending
    draftSeqRef.current++;
    if (draftTimerRef.current !== null) {
      window.clearTimeout(draftTimerRef.current);
      draftTimerRef.current = null;
    }
    sendingRef.current = true;
    setSending(true);
    setErrorMsg(null);
    try {
      const { htmlBody, textBody, activeInlineAttachments } =
        buildCombinedBody();
      await sendMessage(slot, {
        draftId,
        identityId,
        from: fromAddresses,
        to,
        cc,
        bcc,
        subject,
        htmlBody,
        textBody,
        inReplyTo: initial.inReplyTo,
        references: initial.references,
        attachments: [...attachments, ...activeInlineAttachments],
      });
      onSent();
    } catch (err) {
      sendingRef.current = false;
      const msg =
        err instanceof ApiError ? err.message : "Failed to send message.";
      setErrorMsg(msg);
    } finally {
      if (isMountedRef.current) {
        setSending(false);
      }
    }
  };

  const handleDiscard = async () => {
    if (draftId) {
      try {
        await deleteDraft(slot, draftId);
      } catch {
        // best-effort cleanup
      }
    }
    onDiscard();
  };

  const handleEditorKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      void handleSend();
    }
  };

  return (
    <div
      className={cn(
        "flex flex-col bg-card text-card-foreground",
        fullscreen && "flex-1 min-h-0",
        isDragging && "ring-2 ring-primary ring-inset"
      )}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={handleDrop}
    >
      {/* From Selector */}
      <div className="flex items-center justify-between gap-2 border-b px-3 py-1.5 text-xs">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <span className="w-10 shrink-0 font-medium text-muted-foreground">
            From
          </span>
          {identitiesLoading ? (
            <span className="text-muted-foreground">Loading identity...</span>
          ) : identitiesError ? (
            <span className="flex items-center gap-2 text-destructive">
              <span className="truncate">{identitiesError}</span>
              {onRetryIdentities && (
                <button
                  type="button"
                  onClick={onRetryIdentities}
                  className="underline hover:no-underline cursor-pointer shrink-0"
                >
                  Retry
                </button>
              )}
            </span>
          ) : identities.length > 1 ? (
            <select
              value={identityId}
              onChange={(e) => {
                setIdentityId(e.target.value);
                markDirty();
              }}
              className="bg-transparent text-xs font-medium outline-none truncate max-w-full cursor-pointer"
            >
              {identities.map((id) => (
                <option key={id.id} value={id.id} className="bg-popover text-popover-foreground">
                  {id.name ? `${id.name} <${id.email}>` : id.email}
                </option>
              ))}
            </select>
          ) : (
            <span className="truncate font-medium">
              {selectedIdentity
                ? selectedIdentity.name
                  ? `${selectedIdentity.name} <${selectedIdentity.email}>`
                  : selectedIdentity.email
                : "No sender identity available."}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 text-[11px] text-muted-foreground shrink-0">
          {draftStatus === "saving" && <span>Saving draft...</span>}
          {draftStatus === "saved" && !dirty && <span>Draft saved</span>}
        </div>
      </div>

      {/* Recipients */}
      <RecipientInput
        label="To"
        value={to}
        onChange={(next) => {
          setTo(next);
          markDirty();
        }}
        autoFocus={!compact}
        rightSlot={
          (!showCc || !showBcc) && (
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              {!showCc && (
                <button
                  type="button"
                  onClick={() => setShowCc(true)}
                  className="hover:text-foreground cursor-pointer"
                >
                  Cc
                </button>
              )}
              {!showBcc && (
                <button
                  type="button"
                  onClick={() => setShowBcc(true)}
                  className="hover:text-foreground cursor-pointer"
                >
                  Bcc
                </button>
              )}
            </div>
          )
        }
      />

      {showCc && (
        <RecipientInput
          label="Cc"
          value={cc}
          onChange={(next) => {
            setCc(next);
            markDirty();
          }}
        />
      )}

      {showBcc && (
        <RecipientInput
          label="Bcc"
          value={bcc}
          onChange={(next) => {
            setBcc(next);
            markDirty();
          }}
        />
      )}

      {/* Subject */}
      {initial.showSubject !== false && (
        <div className="flex items-center gap-2 border-b px-3 py-1.5">
          <span className="w-10 shrink-0 text-xs font-medium text-muted-foreground">
            Subj
          </span>
          <input
            type="text"
            value={subject}
            onChange={(e) => {
              setSubject(e.target.value);
              markDirty();
            }}
            placeholder="Subject"
            className="flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
        </div>
      )}

      {/* Rich-Text Formatting Toolbar */}
      <ComposerToolbar
        inlineImageInputRef={inlineImageInputRef}
        uploadingInlineCount={uploadingInlineCount}
        onSaveSelection={saveSelection}
        onExecFormat={execFormat}
        onApplyBlockStyle={applyBlockStyle}
        onApplyFontSize={applyFontSize}
        onApplyTextColor={applyTextColor}
        onApplyHighlightColor={applyHighlightColor}
        onInsertLink={handleInsertLink}
        onInsertInlineImage={(file) => void insertInlineImageFile(file)}
      />

      {/* Editor Area */}
      <div
        className={cn(
          "overflow-y-auto px-3 py-2.5 text-sm mail-scalable-text",
          fullscreen
            ? "flex-1 min-h-0"
            : compact
              ? "min-h-32 max-h-72"
              : "min-h-48 max-h-96"
        )}
      >
        <div
          ref={editorRef}
          contentEditable
          suppressContentEditableWarning
          onInput={markDirty}
          onPaste={handleEditorPaste}
          onKeyDown={handleEditorKeyDown}
          onMouseUp={saveSelection}
          onKeyUp={saveSelection}
          className="min-h-24 outline-none leading-relaxed [&_h1]:text-xl [&_h1]:font-bold [&_h1]:my-1.5 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:my-1 [&_h3]:text-base [&_h3]:font-semibold [&_h3]:my-1 [&_blockquote]:border-l-2 [&_blockquote]:border-border [&_blockquote]:pl-3 [&_blockquote]:my-1.5 [&_blockquote]:text-muted-foreground [&_pre]:rounded-md [&_pre]:bg-muted [&_pre]:p-2.5 [&_pre]:font-mono [&_pre]:text-xs [&_pre]:my-1.5 [&_a]:text-primary [&_a]:underline [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5"
        />

        {initial.quotedHtml && (
          <div className="mt-2">
            <button
              type="button"
              onClick={() => setShowQuote((v) => !v)}
              className="rounded border px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-accent cursor-pointer"
              title={showQuote ? "Hide quoted text" : "Show quoted text"}
            >
              {showQuote ? "Hide quoted text" : "•••"}
            </button>
            <div
              ref={quoteRef}
              contentEditable
              suppressContentEditableWarning
              className={cn(
                "mt-2 text-xs text-muted-foreground outline-none",
                !showQuote && "hidden"
              )}
              dangerouslySetInnerHTML={{
                __html: sanitizeComposerHtml(initial.quotedHtml, true),
              }}
            />
          </div>
        )}
      </div>

      {/* Attachments Bar */}
      {(attachments.length > 0 || uploading.length > 0) && (
        <div className="flex flex-wrap gap-1.5 border-t px-3 py-2 bg-muted/20">
          {attachments.map((att) => (
            <span
              key={att.blobId}
              className="inline-flex items-center gap-1.5 rounded-md border bg-background px-2 py-1 text-xs"
            >
              <Paperclip className="h-3 w-3 text-muted-foreground" />
              <span className="max-w-40 truncate font-medium">{att.name}</span>
              <span className="text-[11px] text-muted-foreground">
                {formatBytes(att.size)}
              </span>
              <button
                type="button"
                onClick={() => {
                  setAttachments((prev) =>
                    prev.filter((a) => a.blobId !== att.blobId)
                  );
                  markDirty();
                }}
                className="text-muted-foreground hover:text-foreground cursor-pointer"
                aria-label={`Remove ${att.name}`}
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
          {uploading.map((u) => (
            <span
              key={u.localId}
              className="inline-flex items-center gap-1.5 rounded-md border bg-background px-2 py-1 text-xs text-muted-foreground"
            >
              <Loader2 className="h-3 w-3 animate-spin" />
              <span className="max-w-40 truncate">{u.name}</span>
              <span className="text-[11px]">{formatBytes(u.size)}</span>
            </span>
          ))}
        </div>
      )}

      {errorMsg && (
        <div className="border-t bg-destructive/10 px-3 py-1.5 text-xs text-destructive">
          {errorMsg}
        </div>
      )}

      {/* Footer Actions */}
      <div className="flex items-center justify-between border-t px-3 py-2">
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            disabled={sending || uploading.length > 0 || uploadingInlineCount > 0}
            onClick={() => void handleSend()}
            title="Send (Ctrl/Cmd + Enter)"
          >
            {sending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Send className="h-3.5 w-3.5" />
            )}
            {sending ? "Sending..." : "Send"}
          </Button>

          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files) {
                void handleFiles(e.target.files);
                e.target.value = "";
              }
            }}
          />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => fileInputRef.current?.click()}
            title="Attach files"
          >
            <Paperclip className="h-3.5 w-3.5" />
            Attach
          </Button>
        </div>

        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-8 w-8 text-muted-foreground hover:text-destructive"
          onClick={() => void handleDiscard()}
          title="Discard draft"
        >
          <Trash2 className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}
