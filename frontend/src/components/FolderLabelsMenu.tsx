import { useState } from "react";
import { Check, FolderInput, Tag } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import type { MailActionType, MailboxItem } from "@/lib/api";

interface FolderLabelsMenuProps {
  mailboxes: MailboxItem[];
  currentMailboxIds: string[];
  onAction: (action: MailActionType, targetMailboxId: string) => Promise<void>;
  compact?: boolean;
}

export function FolderLabelsMenu({
  mailboxes,
  currentMailboxIds,
  onAction,
  compact = false,
}: FolderLabelsMenuProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const customFolders = mailboxes.filter((m) => !m.role);
  const currentSet = new Set(currentMailboxIds);

  const run = async (action: MailActionType, mailboxId: string) => {
    setBusyId(mailboxId);
    try {
      await onAction(action, mailboxId);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="flex items-center gap-1">
      {customFolders.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size={compact ? "icon" : "sm"}
              className={compact ? "h-7 w-7" : "h-8 px-2 text-xs"}
              title="Labels"
            >
              <Tag className="h-3.5 w-3.5" />
              {!compact && <span className="ml-1 hidden sm:inline">Labels</span>}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuLabel className="text-xs">
              Toggle Labels
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            {customFolders.map((mb) => {
              const active = currentSet.has(mb.id);
              return (
                <DropdownMenuItem
                  key={mb.id}
                  disabled={busyId === mb.id}
                  onSelect={(e) => {
                    e.preventDefault();
                    void run(active ? "remove_mailbox" : "add_mailbox", mb.id);
                  }}
                  className="flex items-center justify-between text-xs"
                >
                  <span className="truncate">{mb.name}</span>
                  {active && <Check className="h-3.5 w-3.5 text-primary shrink-0" />}
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size={compact ? "icon" : "sm"}
            className={compact ? "h-7 w-7" : "h-8 px-2 text-xs"}
            title="Move to folder"
          >
            <FolderInput className="h-3.5 w-3.5" />
            {!compact && <span className="ml-1 hidden sm:inline">Move</span>}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48 max-h-72 overflow-y-auto">
          <DropdownMenuLabel className="text-xs">Move to</DropdownMenuLabel>
          <DropdownMenuSeparator />
          {mailboxes.map((mb) => (
            <DropdownMenuItem
              key={mb.id}
              disabled={busyId === mb.id}
              onSelect={() => void run("move", mb.id)}
              className="text-xs"
            >
              <span className="truncate">{mb.name}</span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
