"use client";
import { useSyncExternalStore } from "react";

export type Theme = "light" | "dark";

const read = (): Theme => (document.documentElement.dataset.theme === "light" ? "light" : "dark");
function subscribe(cb: () => void) {
  const obs = new MutationObserver(cb);
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => obs.disconnect();
}

/** Current theme; re-renders when the toggle changes it. */
export function useTheme(): Theme {
  return useSyncExternalStore(subscribe, read, () => "dark");
}

export function setTheme(t: Theme) {
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem("theme", t); } catch { /* storage blocked: theme still applies for this visit */ }
}

/** Reads a CSS custom property (theme token) for canvas drawing, which can't use CSS variables directly. */
// Read from <body> so area-scoped overrides (the employee panel's navy surfaces) are included.
export const cssVar = (name: string) => getComputedStyle(document.body).getPropertyValue(name).trim();
