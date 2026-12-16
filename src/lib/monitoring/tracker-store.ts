"use client";
import { useSyncExternalStore } from "react";
import { monitoringFetch } from "@/lib/monitoring/client";

export type BreakType = "lunch" | "tea" | "personal";
export type TrackerPolicy = {
  idleReminderMinutes: number; breakLimits: Record<BreakType, number> & { dailyTotal: number };
  /** Set by admins in System Settings; older servers may omit them (defaults apply). */
  idleThresholdSeconds?: number; activityIntervalSeconds?: 5 | 10; sessionTimeoutMinutes?: number;
};
export type TrackerState = {
  sessionId: string;
  /** "location": office GPS verification is required before a session can start. */
  status: "starting" | "active" | "idle" | "on_break" | "error" | "stopped" | "location";
  loginAt: number | null;
  breakStartedAt: number | null;
  breakType: BreakType | null;
  policy: TrackerPolicy | null;
  error: string;
  /** Bumped whenever something changes that pages should re-fetch (break started/ended). */
  version: number;
};

let state: TrackerState = { sessionId: "", status: "stopped", loginAt: null, breakStartedAt: null, breakType: null, policy: null, error: "", version: 0 };
const listeners = new Set<() => void>();

export const getTracker = () => state;

/** The tracker registers how to (re)start a session, so the location check can retry it once verified. */
let restart: (() => void) | null = null;
export const registerRestart = (fn: (() => void) | null) => { restart = fn; };
export const restartTracker = () => restart?.();
export function setTracker(patch: Partial<TrackerState>) {
  state = { ...state, ...patch };
  listeners.forEach(l => l());
}
function subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; }

/** Live session state for UI (timer, break button, status chip). */
export function useTracker() {
  return useSyncExternalStore(subscribe, getTracker, getTracker);
}

/** Starts a break; the server finds the session itself. Returns limit info for the reminder. */
export async function startBreak(type: BreakType) {
  const r = await monitoringFetch("/api/employee/breaks/start", { type });
  setTracker({ status: "on_break", breakStartedAt: r.breakStartedAt ?? Date.now(), breakType: type, version: state.version + 1 });
  return r as { limitMinutes: number; dailyLimitMinutes: number; usedTodaySeconds: number; usedTypeSeconds: number };
}

export async function endBreak() {
  const r = await monitoringFetch("/api/employee/breaks/end", {});
  setTracker({ status: "active", breakStartedAt: null, breakType: null, version: state.version + 1 });
  return r as { breakSeconds: number; type: BreakType };
}

/** Ends the session on the server (used by Sign out). Never blocks sign-out on failure. */
export async function endSession(reason: "user_logout" | "idle_timeout" = "user_logout") {
  const id = state.sessionId;
  setTracker({ sessionId: "", status: "stopped", loginAt: null, breakStartedAt: null, breakType: null });
  if (id) await monitoringFetch("/api/monitoring/session/end", { sessionId: id, reason }).catch(() => {});
}
