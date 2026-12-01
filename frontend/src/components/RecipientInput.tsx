import { useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import { X } from "lucide-react";
import type { EmailAddress } from "@/lib/api";
import { isValidEmail, parseAddressString } from "@/lib/composeHelpers";
import { cn } from "@/lib/utils";

interface RecipientInputProps {
  label: string;
  value: EmailAddress[];
  onChange: (next: EmailAddress[]) => void;
  placeholder?: string;
  autoFocus?: boolean;
  rightSlot?: React.ReactNode;
}

export function RecipientInput({
  label,
  value,
  onChange,
  placeholder = "Add recipients...",
  autoFocus = false,
  rightSlot,
}: RecipientInputProps) {
  const [draft, setDraft] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const commitText = (raw: string) => {
    const tokens = raw
      .split(/[,;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (tokens.length === 0) return;

    const existingLower = new Set(
      value.map((v) => v.email?.toLowerCase() ?? "").filter(Boolean)
    );
    const additions: EmailAddress[] = [];
    for (const tok of tokens) {
      const parsed = parseAddressString(tok);
      if (!parsed || !parsed.email) continue;
      const lower = parsed.email.toLowerCase();
      if (!existingLower.has(lower)) {
        existingLower.add(lower);
        additions.push(parsed);
      }
    }
    if (additions.length > 0) {
      onChange([...value, ...additions]);
    }
    setDraft("");
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === "Tab" || e.key === ",") {
      if (draft.trim()) {
        e.preventDefault();
        commitText(draft);
      }
    } else if (e.key === "Backspace" && !draft && value.length > 0) {
      e.preventDefault();
      onChange(value.slice(0, -1));
    }
  };

  const handlePaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData("text");
    if (pasted && /[,;\n]/.test(pasted)) {
      e.preventDefault();
      commitText(pasted);
    }
  };

  const removeAt = (idx: number) => {
    onChange(value.filter((_, i) => i !== idx));
  };

  return (
    <div
      className="flex items-start gap-2 border-b px-3 py-1.5 text-sm focus-within:bg-accent/20"
      onClick={() => inputRef.current?.focus()}
    >
      <span className="mt-1.5 w-10 shrink-0 text-xs font-medium text-muted-foreground select-none">
        {label}
      </span>
      <div className="flex flex-1 flex-wrap items-center gap-1.5 min-w-0">
        {value.map((addr, idx) => {
          const email = addr.email ?? "";
          const valid = isValidEmail(email);
          const display = addr.name ? `${addr.name} <${email}>` : email;
          return (
            <span
              key={`${email}-${idx}`}
              className={cn(
                "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs max-w-full",
                valid
                  ? "bg-secondary text-secondary-foreground border-border"
                  : "bg-destructive/10 text-destructive border-destructive/50"
              )}
              title={valid ? display : `Invalid email: ${email}`}
            >
              <span className="truncate max-w-52">{display}</span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  removeAt(idx);
                }}
                className="rounded-sm opacity-70 hover:opacity-100 cursor-pointer"
                aria-label={`Remove ${email}`}
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          );
        })}
        <input
          ref={inputRef}
          type="text"
          value={draft}
          autoFocus={autoFocus}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          onBlur={() => {
            if (draft.trim()) commitText(draft);
          }}
          placeholder={value.length === 0 ? placeholder : ""}
          className="min-w-28 flex-1 bg-transparent py-1 text-sm outline-none placeholder:text-muted-foreground"
        />
      </div>
      {rightSlot && <div className="mt-1 shrink-0">{rightSlot}</div>}
    </div>
  );
}
