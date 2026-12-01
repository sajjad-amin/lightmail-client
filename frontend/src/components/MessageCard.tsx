import {
  ChevronDown,
  ChevronRight,
  Download,
  Paperclip,
} from "lucide-react";
import { EmailBodyFrame } from "@/components/EmailBodyFrame";
import { MessageDetailsPopover } from "@/components/MessageDetailsPopover";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type {
  AttachmentPart,
  EmailAddress,
  ThreadMessage,
} from "@/lib/api";
import { formatBytes, formatRelativeDate } from "@/lib/utils";

interface MessageCardProps {
  slot: number;
  message: ThreadMessage;
  isExpanded: boolean;
  showResumeDraft: boolean;
  onToggleExpand: () => void;
  onShowOriginal: () => void;
  onPreviewAttachment: (att: AttachmentPart) => void;
  onResumeDraft: () => void;
}

function formatAddr(addr: EmailAddress): string {
  if (addr.name && addr.email) return `${addr.name} <${addr.email}>`;
  return addr.name || addr.email || "Unknown";
}

function formatSenderShort(addrs: EmailAddress[]): string {
  if (addrs.length === 0) return "Unknown";
  return addrs[0].name?.trim() || addrs[0].email || "Unknown";
}

function initials(addrs: EmailAddress[]): string {
  const s = formatSenderShort(addrs);
  const parts = s.split(/\s+/);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return s.slice(0, 2).toUpperCase();
}

export function MessageCard({
  slot,
  message: msg,
  isExpanded,
  showResumeDraft,
  onToggleExpand,
  onShowOriginal,
  onPreviewAttachment,
  onResumeDraft,
}: MessageCardProps) {
  return (
    <article className="rounded-xl border bg-card text-card-foreground shadow-xs">
      {/* Message Card Header */}
      <div
        onClick={onToggleExpand}
        className="flex cursor-pointer items-center justify-between gap-3 px-4 py-3 hover:bg-accent/30 transition-colors rounded-xl"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-semibold text-primary">
            {initials(msg.from)}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="truncate text-sm font-semibold">
                {formatSenderShort(msg.from)}
              </span>
              {!msg.keywords["$seen"] && (
                <Badge className="h-4 px-1.5 text-[10px]">New</Badge>
              )}
              {msg.keywords["$draft"] && (
                <Badge
                  variant="outline"
                  className="h-4 px-1.5 text-[10px] text-amber-600 border-amber-500/40"
                >
                  Draft
                </Badge>
              )}
            </div>
            {isExpanded ? (
              <div className="flex items-center gap-1 text-xs text-muted-foreground">
                <span className="truncate">
                  to{" "}
                  {msg.to.length > 0
                    ? msg.to.map(formatAddr).join(", ")
                    : "me"}
                  {msg.cc.length > 0 &&
                    ` · cc ${msg.cc.map(formatAddr).join(", ")}`}
                </span>
                <MessageDetailsPopover
                  message={msg}
                  onShowOriginal={onShowOriginal}
                />
              </div>
            ) : (
              <div className="truncate text-xs text-muted-foreground">
                {msg.preview}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 text-xs text-muted-foreground">
          {msg.attachments.length > 0 && <Paperclip className="h-3.5 w-3.5" />}
          <span>{formatRelativeDate(msg.receivedAt)}</span>
          {isExpanded ? (
            <ChevronDown className="h-4 w-4" />
          ) : (
            <ChevronRight className="h-4 w-4" />
          )}
        </div>
      </div>

      {/* Expanded Body & Attachments */}
      {isExpanded && (
        <div className="border-t px-4 py-3 space-y-3">
          <EmailBodyFrame
            slot={slot}
            htmlBody={msg.htmlBody}
            textBody={msg.textBody}
            inlineParts={msg.inlineParts}
          />

          {msg.attachments.length > 0 && (
            <div className="border-t pt-3">
              <div className="mb-2 text-xs font-medium text-muted-foreground">
                Attachments ({msg.attachments.length})
              </div>
              <div className="flex flex-wrap gap-2">
                {msg.attachments.map((att) => (
                  <button
                    key={att.blobId}
                    type="button"
                    onClick={() => onPreviewAttachment(att)}
                    className="inline-flex items-center gap-2 rounded-md border bg-muted/40 px-2.5 py-1.5 text-xs hover:bg-accent transition-colors cursor-pointer"
                  >
                    <Paperclip className="h-3.5 w-3.5 text-muted-foreground" />
                    <span className="max-w-44 truncate font-medium">
                      {att.name}
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      {formatBytes(att.size)}
                    </span>
                    <Download className="h-3 w-3 text-muted-foreground" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {showResumeDraft && (
            <div className="flex items-center justify-end pt-1">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={onResumeDraft}
              >
                Resume Draft
              </Button>
            </div>
          )}
        </div>
      )}
    </article>
  );
}
