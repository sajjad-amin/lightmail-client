import { useEffect, useState } from "react";
import { Check, Copy, Download, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  fetchRawMessage,
  getRawMessageDownloadUrl,
  type ThreadMessage,
} from "@/lib/api";
import { cn } from "@/lib/utils";

interface RawMessageDialogProps {
  open: boolean;
  slot: number;
  message: ThreadMessage | null;
  onClose: () => void;
}

function AuthPill({ label, status }: { label: string; status: string }) {
  const s = status.toLowerCase();
  const cls =
    s === "pass"
      ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
      : s === "fail" || s === "softfail"
        ? "bg-destructive/15 text-destructive border-destructive/30"
        : "bg-muted text-muted-foreground border-border";

  return (
    <span className={cn("rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase", cls)}>
      {label}: {s}
    </span>
  );
}

export function RawMessageDialog({
  open,
  slot,
  message,
  onClose,
}: RawMessageDialogProps) {
  const [raw, setRaw] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open || !message) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setRaw("");
    fetchRawMessage(slot, message.id)
      .then((text) => {
        if (!cancelled) setRaw(text);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load raw source.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, slot, message]);

  if (!open || !message) return null;

  const splitIdx = raw.search(/\r?\n\r?\n/);
  const headerPart = splitIdx === -1 ? raw : raw.slice(0, splitIdx);
  const bodyPart = splitIdx === -1 ? "" : raw.slice(splitIdx).replace(/^(\r?\n)+/, "");

  const handleCopy = async () => {
    await navigator.clipboard.writeText(raw);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const sec = message.securityInfo;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}
    >
      <div
        className="flex h-[86vh] w-[min(1000px,95vw)] flex-col rounded-xl border bg-card text-card-foreground shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/50 px-4 py-2.5">
          <div className="min-w-0">
            <h3 className="truncate text-sm font-semibold">
              Original Message: {message.subject || "(no subject)"}
            </h3>
            {sec && (
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                <AuthPill label="SPF" status={sec.spf} />
                <AuthPill label="DKIM" status={sec.dkim} />
                <AuthPill label="DMARC" status={sec.dmarc} />
                {message.messageId[0] && (
                  <span className="truncate max-w-80 font-mono text-[11px] text-muted-foreground">
                    {message.messageId[0]}
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 px-2.5 text-xs"
              disabled={!raw}
              onClick={() => void handleCopy()}
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? "Copied" : "Copy"}
            </Button>
            <a
              href={getRawMessageDownloadUrl(slot, message.id)}
              download
              className="inline-flex h-7 items-center gap-1.5 rounded-md border bg-background px-2.5 text-xs font-medium hover:bg-accent transition-colors"
            >
              <Download className="h-3.5 w-3.5" />
              Download .eml
            </a>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              onClick={onClose}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </header>

        <div className="flex-1 overflow-auto bg-zinc-950 p-4 font-mono text-xs leading-relaxed text-zinc-200">
          {loading ? (
            <div className="flex h-full items-center justify-center text-zinc-400">
              <Loader2 className="h-5 w-5 animate-spin mr-2" />
              Loading raw RFC 5322 source...
            </div>
          ) : error ? (
            <div className="text-red-400">{error}</div>
          ) : (
            <div className="space-y-4">
              <div className="whitespace-pre-wrap break-all">
                {headerPart.split(/\r?\n/).map((line, i) => {
                  const colonIdx = line.indexOf(":");
                  if (colonIdx > 0 && !/^\s/.test(line)) {
                    const key = line.slice(0, colonIdx + 1);
                    const val = line.slice(colonIdx + 1);
                    return (
                      <div key={i}>
                        <span className="text-sky-400 font-semibold">{key}</span>
                        <span className="text-zinc-200">{val}</span>
                      </div>
                    );
                  }
                  return (
                    <div key={i} className="text-zinc-300">
                      {line}
                    </div>
                  );
                })}
              </div>

              {bodyPart && (
                <>
                  <div className="border-t border-zinc-800 pt-2 text-[10px] uppercase tracking-wider text-zinc-500">
                    MIME Body
                  </div>
                  <pre className="whitespace-pre-wrap break-all text-zinc-300">
                    {bodyPart}
                  </pre>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
