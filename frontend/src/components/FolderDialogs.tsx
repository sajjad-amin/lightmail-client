import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { MailboxItem } from "@/lib/api";

export type FolderModalState =
  | { mode: "create"; name: string }
  | { mode: "rename"; mailbox: MailboxItem; name: string }
  | { mode: "delete"; mailbox: MailboxItem }
  | null;

interface FolderDialogsProps {
  folderModal: FolderModalState;
  folderBusy: boolean;
  folderError: string | null;
  onChangeModal: (next: FolderModalState) => void;
  onSubmit: (e: React.FormEvent) => void;
}

export function FolderDialogs({
  folderModal,
  folderBusy,
  folderError,
  onChangeModal,
  onSubmit,
}: FolderDialogsProps) {
  if (!folderModal) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={() => !folderBusy && onChangeModal(null)}
    >
      <form
        onSubmit={onSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-xl border bg-card p-5 text-card-foreground shadow-xl space-y-3"
      >
        <h3 className="text-sm font-semibold">
          {folderModal.mode === "create"
            ? "Create Folder / Label"
            : folderModal.mode === "rename"
              ? "Rename Folder / Label"
              : `Delete "${folderModal.mailbox.name}"?`}
        </h3>

        {folderModal.mode === "delete" ? (
          <p className="text-xs text-muted-foreground">
            This deletes the folder/label. Any messages inside will remain in
            your account.
          </p>
        ) : (
          <Input
            autoFocus
            value={folderModal.name}
            onChange={(e) =>
              onChangeModal({ ...folderModal, name: e.target.value })
            }
            placeholder="Folder name"
            className="h-9 text-sm"
          />
        )}

        {folderError && (
          <p className="text-xs text-destructive">{folderError}</p>
        )}

        <div className="flex items-center justify-end gap-2 pt-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={folderBusy}
            onClick={() => onChangeModal(null)}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            size="sm"
            variant={folderModal.mode === "delete" ? "destructive" : "default"}
            disabled={
              folderBusy ||
              (folderModal.mode !== "delete" && !folderModal.name.trim())
            }
          >
            {folderBusy
              ? "Working..."
              : folderModal.mode === "create"
                ? "Create"
                : folderModal.mode === "rename"
                  ? "Rename"
                  : "Delete"}
          </Button>
        </div>
      </form>
    </div>
  );
}
