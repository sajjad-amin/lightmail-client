export type ThemeMode = "dark" | "light";

export const THEME_STORAGE_KEY = "lightmail:theme";
export const LAST_ACCOUNT_STORAGE_KEY = "lightmail:lastAccount";

export interface LastAccountPref {
  slotIndex: number;
  email: string;
}

export function loadTheme(): ThemeMode {
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    return raw === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

export function saveTheme(theme: ThemeMode): void {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // ignore storage errors
  }
}

export function applyTheme(theme: ThemeMode): void {
  if (typeof document === "undefined") return;
  document.documentElement.classList.toggle("dark", theme === "dark");
}

export function loadLastAccount(): LastAccountPref | null {
  try {
    const raw = window.localStorage.getItem(LAST_ACCOUNT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LastAccountPref>;
    if (
      typeof parsed?.slotIndex === "number" &&
      Number.isInteger(parsed.slotIndex) &&
      typeof parsed?.email === "string" &&
      parsed.email.trim().length > 0
    ) {
      return {
        slotIndex: parsed.slotIndex,
        email: parsed.email.trim(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveLastAccount(pref: LastAccountPref): void {
  try {
    window.localStorage.setItem(
      LAST_ACCOUNT_STORAGE_KEY,
      JSON.stringify({ slotIndex: pref.slotIndex, email: pref.email })
    );
  } catch {
    // ignore storage errors
  }
}

export function clearLastAccount(): void {
  try {
    window.localStorage.removeItem(LAST_ACCOUNT_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export function resolveDefaultAccountSlot(
  accounts: Array<{ slot_index: number; email: string }>,
  pref: LastAccountPref | null = loadLastAccount()
): number | null {
  if (accounts.length === 0) return null;
  if (pref) {
    const targetEmail = pref.email.toLowerCase();
    const byEmail = accounts.find(
      (a) => a.email.toLowerCase() === targetEmail
    );
    if (byEmail) return byEmail.slot_index;

    const bySlot = accounts.find((a) => a.slot_index === pref.slotIndex);
    if (bySlot) return bySlot.slot_index;
  }
  return accounts[0].slot_index;
}
