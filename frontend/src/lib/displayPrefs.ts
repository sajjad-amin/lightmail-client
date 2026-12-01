export type DisplayScaleMode = "ui" | "text";

export interface DisplayPrefs {
  mode: DisplayScaleMode;
  scale: number;
}

const STORAGE_KEY = "lightmail_display_prefs";
export const DEFAULT_DISPLAY_PREFS: DisplayPrefs = {
  mode: "ui",
  scale: 100,
};

export function clampScale(val: number): number {
  const rounded = Math.round(val / 5) * 5;
  return Math.max(90, Math.min(130, rounded));
}

export function loadDisplayPrefs(): DisplayPrefs {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_DISPLAY_PREFS;
    const parsed = JSON.parse(raw) as Partial<DisplayPrefs>;
    const mode: DisplayScaleMode = parsed.mode === "text" ? "text" : "ui";
    const scale =
      typeof parsed.scale === "number"
        ? clampScale(parsed.scale)
        : DEFAULT_DISPLAY_PREFS.scale;
    return { mode, scale };
  } catch {
    return DEFAULT_DISPLAY_PREFS;
  }
}

export function applyDisplayPrefs(prefs: DisplayPrefs): void {
  const root = document.documentElement;
  if (prefs.mode === "ui") {
    root.style.fontSize = `${prefs.scale}%`;
    root.style.setProperty("--mail-text-scale", "1");
  } else {
    root.style.fontSize = "100%";
    root.style.setProperty("--mail-text-scale", String(prefs.scale / 100));
  }
  window.dispatchEvent(
    new CustomEvent("lightmail:display-prefs", { detail: prefs })
  );
}

export function saveDisplayPrefs(prefs: DisplayPrefs): void {
  const normalized: DisplayPrefs = {
    mode: prefs.mode === "text" ? "text" : "ui",
    scale: clampScale(prefs.scale),
  };
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // ignore storage quota errors
  }
  applyDisplayPrefs(normalized);
}
