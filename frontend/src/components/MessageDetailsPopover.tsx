import { useState } from "react";
import { ChevronDown, Code2, Lock, LockOpen, ShieldAlert, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { EmailAddress, ThreadMessage } from "@/lib/api";
import { cn } from "@/lib/utils";

interface MessageDetailsPopoverProps {
  message: ThreadMessage;
  onShowOriginal: () => void;
}

function fmtAddr(a: EmailAddress): string {
  if (a.name && a.email) return `${a.name} <${a.email}>`;
  return a.name || a.email || "";
}

function AuthBadge({ label, status }: { label: string; status: string }) {
  const s = status.toLowerCase();
  const variant =
    s === "pass"
      ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
      : s === "fail" || s === "softfail"
        ? "bg-destructive/15 text-destructive border-destructive/30"
        : "bg-muted text-muted-foreground border-border";

  return (
    <span
      className={cn(
        "inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-medium uppercase",
        variant
      )}
    >
      {label}: {s}
    </span>
  );
}

export function MessageDetailsPopover({
  message,
  onShowOriginal,
}: MessageDetailsPopoverProps) {
  const [open, setOpen] = useState(false);
  const sec = message.securityInfo;

  return (
    <div className="relative inline-block">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        title="Message security & header details"
        className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
      >
        <ChevronDown className="h-3.5 w-3.5" />
      </button>

      {open && (
        <>
          <div
            className="fixed inset-0 z-40"
            onClick={(e) => {
              e.stopPropagation();
              setOpen(false);
            }}
          />
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute left-0 top-full z-50 mt-1 w-[420px] max-w-[92vw] rounded-xl border bg-popover p-3.5 text-popover-foreground shadow-xl text-xs space-y-2"
          >
            <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5">
              <span className="whitespace-nowrap text-muted-foreground">From:</span>
              <span className="min-w-0 break-all font-medium">
                {message.from.map(fmtAddr).join(", ") || "Unknown"}
              </span>

              {message.replyTo.length > 0 && (
                <>
                  <span className="whitespace-nowrap text-muted-foreground">Reply-To:</span>
                  <span className="min-w-0 break-all">
                    {message.replyTo.map(fmtAddr).join(", ")}
                  </span>
                </>
              )}

              <span className="whitespace-nowrap text-muted-foreground">To:</span>
              <span className="min-w-0 break-all">
                {message.to.map(fmtAddr).join(", ") || "—"}
              </span>

              {message.cc.length > 0 && (
                <>
                  <span className="whitespace-nowrap text-muted-foreground">Cc:</span>
                  <span className="min-w-0 break-all">
                    {message.cc.map(fmtAddr).join(", ")}
                  </span>
                </>
              )}

              <span className="whitespace-nowrap text-muted-foreground">Date:</span>
              <span className="min-w-0 break-words">{new Date(message.receivedAt).toLocaleString()}</span>

              <span className="whitespace-nowrap text-muted-foreground">Subject:</span>
              <span className="min-w-0 break-words">{message.subject}</span>

              {message.messageId.length > 0 && (
                <>
                  <span className="whitespace-nowrap text-muted-foreground">Message-ID:</span>
                  <span className="min-w-0 break-all font-mono text-[11px] text-muted-foreground">
                    {message.messageId[0]}
                  </span>
                </>
              )}

              {sec?.mailedBy && (
                <>
                  <span className="whitespace-nowrap text-muted-foreground">Mailed-by:</span>
                  <span className="min-w-0 break-all">{sec.mailedBy}</span>
                </>
              )}

              {sec?.signedBy && (
                <>
                  <span className="whitespace-nowrap text-muted-foreground">Signed-by:</span>
                  <span className="min-w-0 break-all">{sec.signedBy}</span>
                </>
              )}

              {sec && (
                <>
                  <span className="whitespace-nowrap text-muted-foreground">Security:</span>
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex items-center gap-1.5">
                      {sec.tlsEncrypted ? (
                        <>
                          <Lock className="h-3.5 w-3.5 text-emerald-500" />
                          <span>Standard encryption (TLS)</span>
                        </>
                      ) : (
                        <>
                          <LockOpen className="h-3.5 w-3.5 text-amber-500" />
                          <span>Unverified / no TLS hop</span>
                        </>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1">
                      <AuthBadge label="SPF" status={sec.spf} />
                      <AuthBadge label="DKIM" status={sec.dkim} />
                      <AuthBadge label="DMARC" status={sec.dmarc} />
                    </div>
                  </div>
                </>
              )}
            </div>

            {sec?.spf === "fail" || sec?.dmarc === "fail" ? (
              <div className="flex items-center gap-1.5 rounded bg-destructive/10 px-2 py-1 text-[11px] text-destructive">
                <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                <span>Authentication failed — verify sender carefully.</span>
              </div>
            ) : sec?.spf === "pass" && sec?.dkim === "pass" ? (
              <div className="flex items-center gap-1.5 rounded bg-emerald-500/10 px-2 py-1 text-[11px] text-emerald-600 dark:text-emerald-400">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                <span>Sender authenticated via SPF &amp; DKIM.</span>
              </div>
            ) : null}

            <div className="flex items-center justify-between border-t pt-2">
              {sec?.mailer ? (
                <Badge variant="outline" className="text-[10px] font-normal max-w-48 truncate">
                  {sec.mailer}
                </Badge>
              ) : (
                <span />
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 px-2 text-xs"
                onClick={() => {
                  setOpen(false);
                  onShowOriginal();
                }}
              >
                <Code2 className="h-3.5 w-3.5" />
                Show original
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
