import { useEffect } from "react";

interface UseMailShortcutsOptions {
  enabled?: boolean;
  onCompose: () => void;
  onFocusSearch: () => void;
  onNextThread: () => void;
  onPrevThread: () => void;
  onArchive: () => void;
  onTrash: () => void;
  onReply: () => void;
  onReplyAll: () => void;
  onForward: () => void;
  onEscape: () => void;
  onToggleHelp: () => void;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
    return true;
  }
  if (target.isContentEditable) {
    return true;
  }
  return Boolean(target.closest('[contenteditable="true"]'));
}

export function useMailShortcuts(opts: UseMailShortcutsOptions) {
  useEffect(() => {
    if (opts.enabled === false) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        opts.onEscape();
        return;
      }

      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (isEditableTarget(e.target)) return;

      switch (e.key) {
        case "c":
          e.preventDefault();
          opts.onCompose();
          break;
        case "/":
          e.preventDefault();
          opts.onFocusSearch();
          break;
        case "j":
          e.preventDefault();
          opts.onNextThread();
          break;
        case "k":
          e.preventDefault();
          opts.onPrevThread();
          break;
        case "e":
          e.preventDefault();
          opts.onArchive();
          break;
        case "#":
          e.preventDefault();
          opts.onTrash();
          break;
        case "r":
          e.preventDefault();
          opts.onReply();
          break;
        case "a":
          e.preventDefault();
          opts.onReplyAll();
          break;
        case "f":
          e.preventDefault();
          opts.onForward();
          break;
        case "?":
          e.preventDefault();
          opts.onToggleHelp();
          break;
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [opts]);
}
