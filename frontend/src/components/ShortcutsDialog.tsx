import { X } from "lucide-react";
import { Button } from "@/components/ui/button";

interface ShortcutsDialogProps {
  open: boolean;
  onClose: () => void;
}

const SHORTCUTS: Array<[string, string]> = [
  ["c", "Compose new message"],
  ["/", "Focus search bar"],
  ["j / k", "Next / previous thread"],
  ["e", "Archive thread"],
  ["#", "Move thread to Trash"],
  ["r", "Reply to latest message"],
  ["a", "Reply All to latest message"],
  ["f", "Forward latest message"],
  ["Ctrl/Cmd + Enter", "Send message (in composer)"],
  ["Escape", "Clear selection / close dialog"],
  ["?", "Show / hide keyboard shortcuts"],
];

export function ShortcutsDialog({ open, onClose }: ShortcutsDialogProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-xl border bg-card p-4 text-card-foreground shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between border-b pb-2">
          <h3 className="text-sm font-semibold">Keyboard Shortcuts</h3>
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

        <div className="space-y-1.5 text-xs">
          {SHORTCUTS.map(([keys, desc]) => (
            <div
              key={keys}
              className="flex items-center justify-between py-1 border-b border-border/40 last:border-b-0"
            >
              <span className="text-muted-foreground">{desc}</span>
              <kbd className="rounded border bg-muted px-1.5 py-0.5 font-mono text-[11px] font-medium">
                {keys}
              </kbd>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
