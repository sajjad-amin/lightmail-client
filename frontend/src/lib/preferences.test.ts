import { beforeEach, describe, expect, it } from "vitest";
import {
  applyTheme,
  clearLastAccount,
  loadLastAccount,
  loadTheme,
  resolveDefaultAccountSlot,
  saveLastAccount,
  saveTheme,
  THEME_STORAGE_KEY,
} from "./preferences";

describe("preferences", () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.classList.remove("dark");
  });

  it("persists light/dark theme and defaults to dark on missing or invalid values", () => {
    expect(loadTheme()).toBe("dark");

    saveTheme("light");
    expect(loadTheme()).toBe("light");
    applyTheme(loadTheme());
    expect(document.documentElement.classList.contains("dark")).toBe(false);

    saveTheme("dark");
    applyTheme(loadTheme());
    expect(document.documentElement.classList.contains("dark")).toBe(true);

    window.localStorage.setItem(THEME_STORAGE_KEY, "invalid-theme");
    expect(loadTheme()).toBe("dark");
  });

  it("persists last account and resolves by email first, then slotIndex, then fallback", () => {
    const accounts = [
      { slot_index: 0, email: "first@example.com" },
      { slot_index: 1, email: "second@example.com" },
    ];

    expect(resolveDefaultAccountSlot(accounts)).toBe(0);

    saveLastAccount({ slotIndex: 1, email: "second@example.com" });
    expect(loadLastAccount()).toEqual({
      slotIndex: 1,
      email: "second@example.com",
    });
    expect(resolveDefaultAccountSlot(accounts)).toBe(1);

    // Shifted slot index after removing first account
    const shifted = [{ slot_index: 0, email: "second@example.com" }];
    expect(resolveDefaultAccountSlot(shifted)).toBe(0);

    // Logged out saved account falls back to first available
    const other = [{ slot_index: 2, email: "third@example.com" }];
    expect(resolveDefaultAccountSlot(other)).toBe(2);

    clearLastAccount();
    expect(loadLastAccount()).toBeNull();
    expect(resolveDefaultAccountSlot([])).toBeNull();
  });
});
