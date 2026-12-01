import { useEffect, useState } from "react";
import { SlidersHorizontal, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  formatSearchQuery,
  parseSearchQuery,
  type ParsedSearchQuery,
} from "@/lib/searchParser";
import { cn } from "@/lib/utils";

interface AdvancedSearchPopoverProps {
  searchQuery: string;
  activeMailboxName?: string;
  onApply: (nextQuery: string) => void;
  onClearAll: () => void;
}

export function AdvancedSearchPopover({
  searchQuery,
  activeMailboxName,
  onApply,
  onClearAll,
}: AdvancedSearchPopoverProps) {
  const [open, setOpen] = useState(false);

  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [subject, setSubject] = useState("");
  const [words, setWords] = useState("");
  const [sizeOp, setSizeOp] = useState<"larger" | "smaller">("larger");
  const [sizeMb, setSizeMb] = useState("");
  const [after, setAfter] = useState("");
  const [before, setBefore] = useState("");
  const [scope, setScope] = useState<"mailbox" | "all">("mailbox");
  const [hasAttachment, setHasAttachment] = useState(false);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [starredOnly, setStarredOnly] = useState(false);

  useEffect(() => {
    if (!open) return;
    const parsed = parseSearchQuery(searchQuery);
    setFrom(parsed.from ?? "");
    setTo(parsed.to ?? "");
    setSubject(parsed.subject ?? "");
    setWords(parsed.q ?? "");
    if (parsed.maxSize && !parsed.minSize) {
      setSizeOp("smaller");
      setSizeMb(
        String(Math.round((parsed.maxSize / (1024 * 1024)) * 100) / 100)
      );
    } else if (parsed.minSize) {
      setSizeOp("larger");
      setSizeMb(
        String(Math.round((parsed.minSize / (1024 * 1024)) * 100) / 100)
      );
    } else {
      setSizeOp("larger");
      setSizeMb("");
    }
    setAfter(parsed.after ?? "");
    setBefore(parsed.before ?? "");
    setScope(parsed.scope === "all" ? "all" : "mailbox");
    setHasAttachment(Boolean(parsed.hasAttachment));
    setUnreadOnly(Boolean(parsed.unreadOnly));
    setStarredOnly(Boolean(parsed.starredOnly));
  }, [open, searchQuery]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedSize = Number.parseFloat(sizeMb);
    const sizeBytes =
      Number.isFinite(parsedSize) && parsedSize > 0
        ? Math.round(parsedSize * 1024 * 1024)
        : undefined;

    const nextFilters: ParsedSearchQuery = {
      q: words.trim(),
      from: from.trim() || undefined,
      to: to.trim() || undefined,
      subject: subject.trim() || undefined,
      after: after || undefined,
      before: before || undefined,
      hasAttachment: hasAttachment || undefined,
      unreadOnly: unreadOnly || undefined,
      starredOnly: starredOnly || undefined,
      minSize: sizeOp === "larger" ? sizeBytes : undefined,
      maxSize: sizeOp === "smaller" ? sizeBytes : undefined,
      scope: scope === "all" ? "all" : undefined,
    };

    onApply(formatSearchQuery(nextFilters));
    setOpen(false);
  };

  const handleClear = () => {
    setFrom("");
    setTo("");
    setSubject("");
    setWords("");
    setSizeOp("larger");
    setSizeMb("");
    setAfter("");
    setBefore("");
    setScope("mailbox");
    setHasAttachment(false);
    setUnreadOnly(false);
    setStarredOnly(false);
    onClearAll();
    setOpen(false);
  };

  const parsedCurrent = parseSearchQuery(searchQuery);
  const hasAdvanced = Boolean(
    parsedCurrent.from ||
      parsedCurrent.to ||
      parsedCurrent.subject ||
      parsedCurrent.after ||
      parsedCurrent.before ||
      parsedCurrent.minSize ||
      parsedCurrent.maxSize ||
      parsedCurrent.starredOnly ||
      parsedCurrent.scope === "all"
  );

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title="Show search options"
        className={cn(
          "flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer",
          (open || hasAdvanced) && "text-primary"
        )}
      >
        <SlidersHorizontal className="h-3.5 w-3.5" />
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <form
            onSubmit={handleSubmit}
            onClick={(e) => e.stopPropagation()}
            className="fixed left-3 right-3 top-24 z-50 md:absolute md:left-auto md:right-0 md:top-full md:mt-2 md:w-[360px] rounded-xl border bg-popover p-4 text-popover-foreground shadow-2xl space-y-3 text-xs"
          >
            <div className="flex items-center justify-between">
              <span className="font-semibold text-sm">Search Options</span>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded p-0.5 text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-[76px_1fr] items-center gap-x-2 gap-y-2">
              <label className="text-muted-foreground">From</label>
              <Input
                value={from}
                onChange={(e) => setFrom(e.target.value)}
                placeholder="sender@example.com"
                className="h-7 text-xs"
              />

              <label className="text-muted-foreground">To</label>
              <Input
                value={to}
                onChange={(e) => setTo(e.target.value)}
                placeholder="recipient@example.com"
                className="h-7 text-xs"
              />

              <label className="text-muted-foreground">Subject</label>
              <Input
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Subject keywords"
                className="h-7 text-xs"
              />

              <label className="text-muted-foreground">Has words</label>
              <Input
                value={words}
                onChange={(e) => setWords(e.target.value)}
                placeholder="Body or general text"
                className="h-7 text-xs"
              />

              <label className="text-muted-foreground">Size</label>
              <div className="flex items-center gap-1.5">
                <select
                  value={sizeOp}
                  onChange={(e) =>
                    setSizeOp(e.target.value as "larger" | "smaller")
                  }
                  className="h-7 rounded-md border bg-background px-2 text-xs"
                >
                  <option value="larger">Greater than</option>
                  <option value="smaller">Less than</option>
                </select>
                <Input
                  type="number"
                  min={0}
                  step="0.5"
                  value={sizeMb}
                  onChange={(e) => setSizeMb(e.target.value)}
                  placeholder="MB"
                  className="h-7 w-20 text-xs"
                />
                <span className="text-muted-foreground">MB</span>
              </div>

              <label className="text-muted-foreground">Date range</label>
              <div className="grid grid-cols-2 gap-1.5">
                <Input
                  type="date"
                  value={after}
                  onChange={(e) => setAfter(e.target.value)}
                  title="After date"
                  className="h-7 px-1.5 text-[11px]"
                />
                <Input
                  type="date"
                  value={before}
                  onChange={(e) => setBefore(e.target.value)}
                  title="Before date"
                  className="h-7 px-1.5 text-[11px]"
                />
              </div>

              <label className="text-muted-foreground">Search in</label>
              <select
                value={scope}
                onChange={(e) =>
                  setScope(e.target.value as "mailbox" | "all")
                }
                className="h-7 rounded-md border bg-background px-2 text-xs"
              >
                <option value="mailbox">
                  Current folder ({activeMailboxName || "Inbox"})
                </option>
                <option value="all">All Mail</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-1">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={hasAttachment}
                  onChange={(e) => setHasAttachment(e.target.checked)}
                  className="accent-primary"
                />
                <span>Has attachment</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={unreadOnly}
                  onChange={(e) => setUnreadOnly(e.target.checked)}
                  className="accent-primary"
                />
                <span>Unread only</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={starredOnly}
                  onChange={(e) => setStarredOnly(e.target.checked)}
                  className="accent-primary"
                />
                <span>Starred only</span>
              </label>
            </div>

            <div className="flex items-center justify-end gap-2 border-t pt-2.5">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 px-2.5 text-xs"
                onClick={handleClear}
              >
                Clear
              </Button>
              <Button type="submit" size="sm" className="h-7 px-3 text-xs">
                Search
              </Button>
            </div>
          </form>
        </>
      )}
    </div>
  );
}
