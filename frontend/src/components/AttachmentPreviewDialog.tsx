import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Download,
  FileWarning,
  Loader2,
  Maximize2,
  Minimize2,
  ShieldCheck,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { getBlobUrl, type AttachmentPart } from "@/lib/api";
import { classifyAttachment } from "@/lib/attachmentSafety";
import { cn, formatBytes } from "@/lib/utils";

interface AttachmentPreviewDialogProps {
  open: boolean;
  slot: number;
  attachment: AttachmentPart | null;
  onClose: () => void;
}

export function AttachmentPreviewDialog({
  open,
  slot,
  attachment,
  onClose,
}: AttachmentPreviewDialogProps) {
  const [actualSize, setActualSize] = useState(false);
  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);

  const classification = attachment
    ? classifyAttachment(attachment.type, attachment.name)
    : null;

  const downloadUrl = attachment
    ? getBlobUrl(slot, attachment.blobId, {
        name: attachment.name,
        type: attachment.type,
      })
    : "";

  const inlineImageUrl = attachment
    ? getBlobUrl(slot, attachment.blobId, {
        name: attachment.name,
        type: attachment.type,
        inline: true,
      })
    : "";

  useEffect(() => {
    setActualSize(false);
  }, [attachment?.blobId, open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!open || !attachment || classification?.category !== "pdf") {
      setPdfBlobUrl(null);
      setPdfLoading(false);
      setPdfError(null);
      return;
    }

    let cancelled = false;
    let createdUrl: string | null = null;
    const controller = new AbortController();

    setPdfLoading(true);
    setPdfError(null);
    setPdfBlobUrl(null);

    fetch(downloadUrl, {
      credentials: "same-origin",
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(`Failed to load PDF (${res.status})`);
        }
        return res.arrayBuffer();
      })
      .then((buf) => {
        if (cancelled) return;
        const blob = new Blob([buf], { type: "application/pdf" });
        createdUrl = URL.createObjectURL(blob);
        setPdfBlobUrl(createdUrl);
      })
      .catch((err) => {
        if (cancelled || (err instanceof DOMException && err.name === "AbortError")) {
          return;
        }
        setPdfError(
          err instanceof Error ? err.message : "Unable to preview PDF."
        );
      })
      .finally(() => {
        if (!cancelled) {
          setPdfLoading(false);
        }
      });

    return () => {
      cancelled = true;
      controller.abort();
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [open, attachment, classification?.category, downloadUrl]);

  if (!open || !attachment || !classification) return null;

  // "other": Download Confirmation Warning Dialog
  if (classification.category === "other") {
    const highRisk = classification.isHighRisk;
    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
        onClick={onClose}
      >
        <div
          className="w-full max-w-md rounded-xl border bg-card p-5 text-card-foreground shadow-2xl space-y-4"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div
                className={cn(
                  "flex h-9 w-9 shrink-0 items-center justify-center rounded-full",
                  highRisk
                    ? "bg-destructive/15 text-destructive"
                    : "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                )}
              >
                {highRisk ? (
                  <FileWarning className="h-5 w-5" />
                ) : (
                  <AlertTriangle className="h-5 w-5" />
                )}
              </div>
              <div>
                <h3 className="text-sm font-semibold">
                  {highRisk
                    ? "Security Warning: Confirm Download"
                    : "Download Attachment?"}
                </h3>
                <p className="text-xs text-muted-foreground">
                  Preview is not available for this file type.
                </p>
              </div>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-7 w-7 shrink-0"
              onClick={onClose}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>

          <div className="rounded-lg border bg-muted/40 p-3 space-y-1 text-xs">
            <div className="font-medium break-all text-foreground">
              {attachment.name}
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground">
              <span>Size: {formatBytes(attachment.size)}</span>
              <span>Type: {attachment.type || "application/octet-stream"}</span>
            </div>
          </div>

          <div
            className={cn(
              "rounded-lg border px-3 py-2.5 text-xs",
              highRisk
                ? "border-destructive/40 bg-destructive/10 text-destructive"
                : "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300"
            )}
          >
            {highRisk ? (
              <span>
                <strong>
                  Potentially executable or active file type — only download if
                  you trust the sender.
                </strong>
              </span>
            ) : (
              <span>
                Only download attachments from senders you recognize and trust.
              </span>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <a
              href={downloadUrl}
              download={attachment.name}
              onClick={onClose}
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors",
                highRisk
                  ? "bg-destructive text-destructive-foreground hover:bg-destructive/90"
                  : "bg-primary text-primary-foreground hover:bg-primary/90"
              )}
            >
              <Download className="h-3.5 w-3.5" />
              Download file
            </a>
          </div>
        </div>
      </div>
    );
  }

  // "image" or "pdf": Safe Preview Modal
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] w-[min(1000px,95vw)] flex-col rounded-xl border bg-card text-card-foreground shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/50 px-4 py-2.5">
          <div className="min-w-0">
            <h3 className="truncate text-sm font-semibold">
              {attachment.name}
            </h3>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-muted-foreground">
              <span>{formatBytes(attachment.size)}</span>
              <span>{attachment.type || "application/octet-stream"}</span>
              <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                <ShieldCheck className="h-3 w-3" />
                Sandboxed preview
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {classification.category === "image" && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 px-2.5 text-xs"
                onClick={() => setActualSize((v) => !v)}
              >
                {actualSize ? (
                  <>
                    <Minimize2 className="h-3.5 w-3.5" />
                    Fit
                  </>
                ) : (
                  <>
                    <Maximize2 className="h-3.5 w-3.5" />
                    Actual size
                  </>
                )}
              </Button>
            )}
            <a
              href={downloadUrl}
              download={attachment.name}
              className="inline-flex h-7 items-center gap-1.5 rounded-md border bg-background px-2.5 text-xs font-medium hover:bg-accent transition-colors"
            >
              <Download className="h-3.5 w-3.5" />
              {classification.category === "pdf" ? "Download PDF" : "Download"}
            </a>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              onClick={onClose}
              title="Close preview"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </header>

        <div className="flex-1 overflow-auto bg-muted/30 p-4">
          {classification.category === "image" ? (
            <div className="flex min-h-[45vh] items-center justify-center">
              <img
                src={inlineImageUrl}
                alt={attachment.name}
                className={cn(
                  "rounded border bg-background shadow-sm",
                  actualSize
                    ? "max-w-none"
                    : "max-h-[75vh] max-w-full object-contain"
                )}
              />
            </div>
          ) : pdfLoading ? (
            <div className="flex h-[75vh] items-center justify-center text-xs text-muted-foreground">
              <Loader2 className="mr-2 h-5 w-5 animate-spin" />
              Loading PDF preview...
            </div>
          ) : pdfError ? (
            <div className="flex h-[50vh] flex-col items-center justify-center gap-3 text-center text-xs">
              <p className="text-destructive font-medium">{pdfError}</p>
              <a
                href={downloadUrl}
                download={attachment.name}
                className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary/90"
              >
                <Download className="h-3.5 w-3.5" />
                Download PDF
              </a>
            </div>
          ) : pdfBlobUrl ? (
            <div className="space-y-2">
              <iframe
                src={pdfBlobUrl}
                title={attachment.name}
                className="w-full h-[75vh] rounded border bg-white"
              />
              <p className="text-center text-[11px] text-muted-foreground">
                If your browser does not render PDFs inline (e.g., on mobile),
                use <strong>Download PDF</strong> above.
              </p>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
