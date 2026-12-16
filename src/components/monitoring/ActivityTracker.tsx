"use client";
import { useEffect } from "react";
import { monitoringFetch } from "@/lib/monitoring/client";
import { getTracker, setTracker } from "@/lib/monitoring/tracker-store";

type Counters = { leftClicks: number; rightClicks: number; doubleClicks: number; keyboardInteractions: number; scrollEvents: number };
const empty = (): Counters => ({ leftClicks: 0, rightClicks: 0, doubleClicks: 0, keyboardInteractions: 0, scrollEvents: 0 });

const BATCH_MS = 10_000;
const HEARTBEAT_MS = 30_000;
/** No mouse/keyboard/scroll input for this long counts as idle. */
const IDLE_AFTER_MS = 60_000;

function device() {
  const ua = navigator.userAgent;
  return {
    browser: /Edg/.test(ua) ? "Edge" : /OPR|Opera/.test(ua) ? "Opera" : /Chrome/.test(ua) ? "Chrome" : /Firefox/.test(ua) ? "Firefox" : /Safari/.test(ua) ? "Safari" : "Other",
    os: /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Mac/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "Other",
    deviceType: (/iPad|Tablet/.test(ua) ? "tablet" : /Mobi/.test(ua) ? "mobile" : "desktop") as "tablet" | "mobile" | "desktop"
  };
}

/**
 * Counts interactions (never their content) while an employee has the app open and reports them every 10s.
 * Resumes the open session after a reload; pauses counting during a break.
 */
export function ActivityTracker() {
  useEffect(() => {
    let stopped = false;
    let lastInteraction = Date.now();
    let intervalStart = Date.now();
    let counters = empty();
    const timers: ReturnType<typeof setInterval>[] = [];

    const touch = () => { lastInteraction = Date.now(); };
    const onMouse = (e: MouseEvent) => { if (e.button === 0) counters.leftClicks++; if (e.button === 2) counters.rightClicks++; touch(); };
    const onDouble = () => { counters.doubleClicks++; touch(); };
    const onKey = () => { counters.keyboardInteractions++; touch(); };
    const onScroll = () => { counters.scrollEvents++; touch(); };
    const onMove = () => touch();
    const visibility = () => document.visibilityState === "visible" ? "visible" : "hidden";

    async function begin() {
      setTracker({ status: "starting", error: "" });
      try {
        const { session } = await monitoringFetch("/api/monitoring/session/current", undefined, "GET");
        if (session) {
          setTracker({ sessionId: session.id, loginAt: session.loginAt, status: session.status === "on_break" ? "on_break" : "active", breakStartedAt: session.breakStartedAt });
        } else {
          const r = await monitoringFetch("/api/monitoring/session/start", { device: device() });
          setTracker({ sessionId: r.sessionId, loginAt: Date.now(), status: "active", breakStartedAt: null });
        }
        intervalStart = Date.now(); counters = empty();
      } catch (e) {
        setTracker({ status: "error", error: e instanceof Error ? e.message : "Monitoring could not start." });
      }
    }

    async function sendBatch() {
      const { sessionId, status } = getTracker();
      const now = Date.now();
      const startMs = intervalStart; intervalStart = now;
      const payload = counters; counters = empty();
      if (stopped || !sessionId || status === "on_break" || status === "starting") return; // breaks are not activity
      // Idle = the part of this interval after IDLE_AFTER_MS without input.
      const idleFrom = Math.max(startMs, lastInteraction + IDLE_AFTER_MS);
      const span = Math.min(10, Math.round((now - startMs) / 1000));
      const idle = Math.min(span, Math.max(0, Math.round((now - idleFrom) / 1000)));
      try {
        await monitoringFetch("/api/monitoring/activity/batch", {
          sessionId, idempotencyKey: `${startMs}`, intervalStartMs: startMs, intervalEndMs: now,
          counters: payload, idleSeconds: idle, activeSeconds: span - idle,
          visibility: visibility(), module: location.pathname.split("/")[1] || "crm"
        });
        if (getTracker().status !== "on_break") setTracker({ status: idle >= 5 ? "idle" : "active" });
      } catch (e) {
        // The session was ended elsewhere (sign-out in another tab, admin action): start a fresh one.
        if (e instanceof Error && /Invalid session/.test(e.message)) void begin();
      }
    }

    async function heartbeat() {
      const { sessionId } = getTracker();
      if (stopped || !sessionId) return;
      try { await monitoringFetch("/api/monitoring/session/heartbeat", { sessionId, visibility: visibility() }); }
      catch (e) { if (e instanceof Error && /Session (ended|not found)/.test(e.message)) void begin(); }
    }

    document.addEventListener("mousedown", onMouse);
    document.addEventListener("dblclick", onDouble);
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousemove", onMove, { passive: true });
    document.addEventListener("scroll", onScroll, { passive: true, capture: true });
    void begin();
    timers.push(setInterval(sendBatch, BATCH_MS), setInterval(heartbeat, HEARTBEAT_MS));

    return () => {
      stopped = true;
      timers.forEach(clearInterval);
      document.removeEventListener("mousedown", onMouse);
      document.removeEventListener("dblclick", onDouble);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("scroll", onScroll, true);
      // The session is not ended on unmount: navigation and refresh must not look like a logout.
    };
  }, []);
  return null;
}
