import { apiFetch, getRuntimeApiBase, setRuntimeBasePath } from "./client";
import type { AccountUnreadItem, PublicConfig, SessionAccount } from "./types";

export async function fetchPublicConfig(): Promise<PublicConfig> {
  try {
    const cfg = await apiFetch<PublicConfig>("/config");
    setRuntimeBasePath(cfg.base_path);
    return cfg;
  } catch (err) {
    if (getRuntimeApiBase() !== "/api") {
      setRuntimeBasePath("");
      const cfg = await apiFetch<PublicConfig>("/config");
      setRuntimeBasePath(cfg.base_path);
      return cfg;
    }
    throw err;
  }
}

export async function fetchAccounts(): Promise<SessionAccount[]> {
  const data = await apiFetch<{ accounts: SessionAccount[] }>("/accounts");
  return data.accounts;
}


export async function fetchAccountsUnread(): Promise<AccountUnreadItem[]> {
  const data = await apiFetch<{ accounts: AccountUnreadItem[] }>(
    "/accounts/unread"
  );
  return data.accounts;
}

export async function loginAccount(email: string, password: string) {
  return apiFetch<{ account: SessionAccount; accounts: SessionAccount[] }>(
    "/accounts/login",
    {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }
  );
}

export async function logoutSlot(slot: number) {
  return apiFetch<{ removed: boolean; remaining: number }>(`/accounts/${slot}`, {
    method: "DELETE",
  });
}

export async function logoutAllAccounts() {
  return apiFetch<{ ok: boolean }>("/auth/logout-all", {
    method: "POST",
  });
}
