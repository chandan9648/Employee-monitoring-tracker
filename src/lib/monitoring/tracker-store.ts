"use client";
import { useSyncExternalStore } from "react";
import { monitoringFetch } from "@/lib/monitoring/client";

export type TrackerState = {
  sessionId: string;
  status: "starting" | "active" | "idle" | "on_break" | "error" | "stopped";
  loginAt: number | null;
  breakStartedAt: number | null;
  error: string;
};

let state: TrackerState = { sessionId: "", status: "stopped", loginAt: null, breakStartedAt: null, error: "" };
const listeners = new Set<() => void>();

export const getTracker = () => state;
export function setTracker(patch: Partial<TrackerState>) {
  state = { ...state, ...patch };
  listeners.forEach(l => l());
}
function subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; }

/** Live session state for UI (timer, break button, status chip). */
export function useTracker() {
  return useSyncExternalStore(subscribe, getTracker, getTracker);
}

export async function startBreak() {
  if (!state.sessionId) throw new Error("No active session yet.");
  const r = await monitoringFetch("/api/monitoring/break", { sessionId: state.sessionId, action: "start" });
  setTracker({ status: "on_break", breakStartedAt: r.breakStartedAt ?? Date.now() });
}

export async function endBreak() {
  if (!state.sessionId) return;
  await monitoringFetch("/api/monitoring/break", { sessionId: state.sessionId, action: "end" });
  setTracker({ status: "active", breakStartedAt: null });
}

/** Ends the session on the server (used by Sign out). Never blocks sign-out on failure. */
export async function endSession() {
  const id = state.sessionId;
  setTracker({ sessionId: "", status: "stopped", loginAt: null, breakStartedAt: null });
  if (id) await monitoringFetch("/api/monitoring/session/end", { sessionId: id, reason: "user_logout" }).catch(() => {});
}
