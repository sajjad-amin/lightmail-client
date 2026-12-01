import { useState } from "react";
import { Maximize2, Minimize2, Minus, Plus, X } from "lucide-react";
import {
  ComposerForm,
  type ComposerInitialData,
} from "@/components/ComposerForm";
import { Button } from "@/components/ui/button";
import type { IdentityItem } from "@/lib/api";
import { cn } from "@/lib/utils";

interface ComposeDialogProps {
  open: boolean;
  slot: number;
  identities: IdentityItem[];
  identitiesLoading?: boolean;
  identitiesError?: string | null;
  onRetryIdentities?: () => void;
  maxUploadMb?: number;
  initial: ComposerInitialData;
  onClose: () => void;
  onSent: () => void;
  onDiscard: () => void;
  onDraftSaved?: (draftId: string) => void;
}

export function ComposeDialog({
  open,
  slot,
  identities,
  identitiesLoading,
  identitiesError,
  onRetryIdentities,
  maxUploadMb,
  initial,
  onClose,
  onSent,
  onDiscard,
  onDraftSaved,
}: ComposeDialogProps) {
  const [minimized, setMinimized] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);

  if (!open) return null;

  return (
    <>
      {fullscreen && !minimized && (
        <div
          className="fixed inset-0 z-40 hidden md:block bg-black/40"
          onClick={() => setFullscreen(false)}
        />
      )}
      <div
        className={cn(
          "fixed z-50 border bg-card shadow-2xl overflow-hidden flex flex-col",
          fullscreen && !minimized
            ? "inset-x-0 top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[92vw] max-w-[1200px] h-[88vh] rounded-xl"
            : "bottom-0 right-4 w-[min(600px,calc(100vw-2rem))] rounded-t-xl"
        )}
      >
        <header
          onClick={() => setMinimized((m) => !m)}
          className="flex items-center justify-between bg-muted/70 px-3.5 py-2 border-b cursor-pointer select-none shrink-0"
        >
          <span className="truncate text-xs font-semibold">
            {initial.subject.trim() ? initial.subject : "New Message"}
          </span>
          <div
            className="flex items-center gap-1"
            onClick={(e) => e.stopPropagation()}
          >
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-6 w-6"
              onClick={() => setMinimized((m) => !m)}
              title={minimized ? "Expand" : "Minimize"}
            >
              {minimized ? (
                <Plus className="h-3.5 w-3.5" />
              ) : (
                <Minus className="h-3.5 w-3.5" />
              )}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="hidden md:inline-flex h-6 w-6"
              onClick={() => {
                setMinimized(false);
                setFullscreen((f) => !f);
              }}
              title={fullscreen ? "Restore size" : "Fullscreen"}
            >
              {fullscreen ? (
                <Minimize2 className="h-3.5 w-3.5" />
              ) : (
                <Maximize2 className="h-3.5 w-3.5" />
              )}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-6 w-6"
              onClick={onClose}
              title="Close (draft preserved)"
            >
              <X className="h-3.5 w-3.5" />
            </Button>
          </div>
        </header>

        <div
          className={cn(
            minimized ? "hidden" : "flex flex-col flex-1 min-h-0"
          )}
        >
          <ComposerForm
            slot={slot}
            identities={identities}
            identitiesLoading={identitiesLoading}
            identitiesError={identitiesError}
            onRetryIdentities={onRetryIdentities}
            maxUploadMb={maxUploadMb}
            initial={initial}
            fullscreen={fullscreen && !minimized}
            onSent={onSent}
            onDiscard={onDiscard}
            onDraftSaved={onDraftSaved}
          />
        </div>
      </div>
    </>
  );
}
