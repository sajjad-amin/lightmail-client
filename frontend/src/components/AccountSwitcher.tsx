import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  ChevronsUpDown,
  LogOut,
  Plus,
  Settings,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { IdentitySettingsDialog } from "@/components/IdentitySettingsDialog";
import {
  fetchAccountsUnread,
  logoutAllAccounts,
  logoutSlot,
  type SessionAccount,
} from "@/lib/api";
import { clearLastAccount, saveLastAccount } from "@/lib/preferences";

interface AccountSwitcherProps {
  accounts: SessionAccount[];
  currentSlot: number;
  onNavigateDone?: () => void;
}

function getInitials(name: string, email: string): string {
  const source = (name || email).trim();
  const parts = source.split(/\s+/);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export function AccountSwitcher({
  accounts,
  currentSlot,
  onNavigateDone,
}: AccountSwitcherProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [settingsTarget, setSettingsTarget] = useState<SessionAccount | null>(
    null
  );
  const [confirmLogout, setConfirmLogout] = useState<
    | { type: "slot"; account: SessionAccount }
    | { type: "all" }
    | null
  >(null);
  const [busyLogout, setBusyLogout] = useState(false);

  const currentAccount =
    accounts.find((a) => a.slot_index === currentSlot) ?? accounts[0];

  const unreadQuery = useQuery({
    queryKey: ["accounts-unread"],
    queryFn: fetchAccountsUnread,
    enabled: accounts.length > 0,
    refetchInterval: 60_000,
  });

  const unreadMap = new Map(
    (unreadQuery.data ?? []).map((u) => [u.slotIndex, u.inboxUnreadEmails ?? 0])
  );
  const otherAccountsUnread = accounts
    .filter((a) => a.slot_index !== currentSlot)
    .reduce((sum, a) => sum + (unreadMap.get(a.slot_index) ?? 0), 0);

  if (!currentAccount) {
    return null;
  }

  const hasSeparateDisplayName = (acc: SessionAccount) =>
    Boolean(
      acc.display_name &&
        acc.display_name.trim() &&
        acc.display_name.trim().toLowerCase() !== acc.email.toLowerCase()
    );

  const handleSelectAccount = (slot: number) => {
    if (slot !== currentSlot) {
      navigate(`/u/${slot}/#inbox`);
      onNavigateDone?.();
    }
  };

  const executeConfirmLogout = async () => {
    if (!confirmLogout) return;
    setBusyLogout(true);
    try {
      if (confirmLogout.type === "all") {
        await logoutAllAccounts();
        clearLastAccount();
        queryClient.setQueryData(["accounts"], []);
        setConfirmLogout(null);
        navigate("/login");
        return;
      }

      const slot = confirmLogout.account.slot_index;
      const res = await logoutSlot(slot);
      await queryClient.invalidateQueries({ queryKey: ["accounts"] });
      setConfirmLogout(null);
      if (res.remaining === 0) {
        clearLastAccount();
        navigate("/login");
      } else if (slot === currentSlot) {
        const next = accounts.find((a) => a.slot_index !== slot);
        if (next) {
          saveLastAccount({ slotIndex: next.slot_index, email: next.email });
          navigate(`/u/${next.slot_index}/#inbox`);
        } else {
          clearLastAccount();
          navigate("/login");
        }
      }
    } finally {
      setBusyLogout(false);
    }
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="outline"
            className="w-full justify-between px-2.5 py-2 h-auto"
          >
            <div className="flex items-center gap-2.5 min-w-0 text-left">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-semibold text-primary">
                {getInitials(
                  currentAccount.display_name,
                  currentAccount.email
                )}
              </div>
              <div className="min-w-0">
                <div className="truncate text-xs font-medium leading-tight">
                  {currentAccount.email}
                </div>
                {hasSeparateDisplayName(currentAccount) && (
                  <div className="truncate text-[11px] text-muted-foreground leading-tight">
                    {currentAccount.display_name}
                  </div>
                )}
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {otherAccountsUnread > 0 && (
                <Badge
                  variant="secondary"
                  className="h-4 px-1.5 text-[10px] bg-primary/15 text-primary"
                  title={`${otherAccountsUnread} unread in other accounts`}
                >
                  +{otherAccountsUnread}
                </Badge>
              )}
              <ChevronsUpDown className="h-3.5 w-3.5 text-muted-foreground" />
            </div>
          </Button>
        </DropdownMenuTrigger>

        <DropdownMenuContent className="w-72" align="start">
            <DropdownMenuLabel>Accounts</DropdownMenuLabel>
            <DropdownMenuGroup>
              {accounts.map((acc) => {
                const isActive = acc.slot_index === currentSlot;
                return (
                  <DropdownMenuItem
                    key={acc.slot_index}
                    onSelect={() => handleSelectAccount(acc.slot_index)}
                    className="flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-secondary text-[10px] font-semibold">
                        {getInitials(acc.display_name, acc.email)}
                      </div>
                      <div className="min-w-0">
                        <div className="truncate text-xs font-medium">
                          {acc.email}
                        </div>
                        {hasSeparateDisplayName(acc) && (
                          <div className="truncate text-[11px] text-muted-foreground">
                            {acc.display_name}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {(unreadMap.get(acc.slot_index) ?? 0) > 0 && (
                        <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">
                          {unreadMap.get(acc.slot_index)}
                        </Badge>
                      )}
                      {isActive && <Check className="h-3.5 w-3.5 text-primary" />}
                      <button
                        type="button"
                        title={`Identity settings for ${acc.email}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSettingsTarget(acc);
                        }}
                        className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
                      >
                        <Settings className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        title="Sign out & remove account"
                        onClick={(e) => {
                          e.stopPropagation();
                          setConfirmLogout({ type: "slot", account: acc });
                        }}
                        className="rounded p-1 text-muted-foreground hover:bg-destructive/15 hover:text-destructive cursor-pointer"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuGroup>

            <DropdownMenuSeparator />

            <DropdownMenuItem
              onSelect={() => {
                navigate("/login?mode=add");
                onNavigateDone?.();
              }}
            >
              <Plus className="h-4 w-4" />
              <span>Add another account</span>
            </DropdownMenuItem>

            <DropdownMenuItem
              onSelect={() => setConfirmLogout({ type: "all" })}
              className="text-destructive focus:text-destructive"
            >
              <LogOut className="h-4 w-4" />
              <span>Sign out of all accounts</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

      {settingsTarget && (
        <IdentitySettingsDialog
          open={Boolean(settingsTarget)}
          slot={settingsTarget.slot_index}
          accountEmail={settingsTarget.email}
          onClose={() => setSettingsTarget(null)}
        />
      )}

      {confirmLogout && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => !busyLogout && setConfirmLogout(null)}
        >
          <div
            className="w-full max-w-sm rounded-xl border bg-card p-5 text-card-foreground shadow-xl space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-sm font-semibold">
              {confirmLogout.type === "all"
                ? "Sign out of all accounts?"
                : `Sign out of ${confirmLogout.account.email}?`}
            </h3>
            <p className="text-xs text-muted-foreground">
              {confirmLogout.type === "all"
                ? "This removes all signed-in accounts from this browser session."
                : "This removes the account from this browser session."}
            </p>
            <div className="flex items-center justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busyLogout}
                onClick={() => setConfirmLogout(null)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={busyLogout}
                onClick={() => void executeConfirmLogout()}
              >
                {busyLogout ? "Signing out..." : "Sign out"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
