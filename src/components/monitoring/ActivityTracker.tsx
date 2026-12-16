"use client";
import { useEffect } from "react";
import { ApiError, monitoringFetch } from "@/lib/monitoring/client";
import { type BreakType, endSession, getTracker, registerRestart, setTracker } from "@/lib/monitoring/tracker-store";
import { toast } from "@/components/ui/feedback";

type Counters = { leftClicks: number; rightClicks: number; doubleClicks: number; keyboardInteractions: number; scrollEvents: number };
const empty = (): Counters => ({ leftClicks: 0, rightClicks: 0, doubleClicks: 0, keyboardInteractions: 0, scrollEvents: 0 });

const BATCH_MS = 10_000;
const HEARTBEAT_MS = 30_000;
/** No mouse/keyboard/scroll input for this long counts as idle (admins can change it in System Settings). */
const idleAfterMs = () => (getTracker().policy?.idleThresholdSeconds ?? 60) * 1000;

function device() {
  const ua = navigator.userAgent;
  return {
    browser: /Edg/.test(ua) ? "Edge" : /OPR|Opera/.test(ua) ? "Opera" : /Chrome/.test(ua) ? "Chrome" : /Firefox/.test(ua) ? "Firefox" : /Safari/.test(ua) ? "Safari" : "Other",
    os: /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Mac/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "Other",
    deviceType: (/iPad|Tablet/.test(ua) ? "tablet" : /Mobi/.test(ua) ? "mobile" : "desktop") as "tablet" | "mobile" | "desktop"
  };
}

/**
 * Counts interactions (never their content) while an employee has the app open and reports them every 5–10s.
 * Resumes the open session after a reload; pauses counting during a break. Raises idle and break-limit reminders.
 */
export function ActivityTracker() {
  useEffect(() => {
    let stopped = false;
    let lastInteraction = Date.now();
    let intervalStart = Date.now();
    let counters = empty();
    const timers: ReturnType<typeof setInterval>[] = [];

    let timedOut = false;
    let batchTimer: ReturnType<typeof setInterval> | null = null;
    /** (Re)starts the activity report timer at the organization's interval (5 or 10 s). */
    const scheduleBatches = (ms: number) => { if (batchTimer) clearInterval(batchTimer); batchTimer = setInterval(sendBatch, ms); };
    const touch = () => {
      lastInteraction = Date.now();
      // After an inactivity timeout, the next interaction starts a new session.
      if (timedOut && !stopped) { timedOut = false; void begin(); }
    };
    const onMouse = (e: MouseEvent) => { if (e.button === 0) counters.leftClicks++; if (e.button === 2) counters.rightClicks++; touch(); };
    const onDouble = () => { counters.doubleClicks++; touch(); };
    const onKey = () => { counters.keyboardInteractions++; touch(); };
    const onScroll = () => { counters.scrollEvents++; touch(); };
    const onMove = () => touch();
    const visibility = () => document.visibilityState === "visible" ? "visible" : "hidden";
    let idleReminded = false;
    let breakReminded = "";

    /** Toast now, plus a stored notification (the server keeps at most one per type per hour). */
    function remind(type: "idle" | "break", minutes: number, breakType?: BreakType) {
      if (type === "idle") toast.warning("Are you still there?", `No activity for ${minutes} minutes. Start a break if you're stepping away.`);
      else toast.warning("Break limit reached", `Your ${breakType} break has passed ${minutes} minutes.`);
      void monitoringFetch("/api/employee/notifications", { type, minutes, breakType }).catch(() => {});
      if (typeof Notification !== "undefined" && Notification.permission === "granted" && document.visibilityState === "hidden") {
        new Notification(type === "idle" ? "You've been idle" : "Break limit reached", { body: type === "idle" ? `No activity for ${minutes} minutes.` : `Your ${breakType} break has passed ${minutes} minutes.` });
      }
    }

    function checkReminders() {
      const t = getTracker();
      if (!t.policy || stopped) return;
      if (t.status === "on_break" && t.breakStartedAt && t.breakType) {
        const limit = t.policy.breakLimits[t.breakType];
        const mins = Math.floor((Date.now() - t.breakStartedAt) / 60_000);
        const key = `${t.breakStartedAt}`;
        if (limit && mins >= limit && breakReminded !== key) { breakReminded = key; remind("break", limit, t.breakType); }
        return;
      }
      const idleMin = Math.floor((Date.now() - lastInteraction) / 60_000);
      const timeout = t.policy.sessionTimeoutMinutes || 0;
      if (timeout && idleMin >= timeout && t.sessionId && !timedOut) {
        timedOut = true;
        void endSession("idle_timeout").then(() => setTracker({ status: "error", error: `Session ended after ${timeout} min without activity. Move the mouse or press a key to start a new one.` }));
        return;
      }
      if (t.policy.idleReminderMinutes && idleMin >= t.policy.idleReminderMinutes) {
        if (!idleReminded) { idleReminded = true; remind("idle", t.policy.idleReminderMinutes); }
      } else idleReminded = false;
    }

    async function begin() {
      setTracker({ status: "starting", error: "" });
      try {
        const { session, policy } = await monitoringFetch("/api/monitoring/session/current", undefined, "GET");
        if (session) {
          const onBreak = session.status === "on_break";
          setTracker({ sessionId: session.id, loginAt: session.loginAt, status: onBreak ? "on_break" : "active", breakStartedAt: onBreak ? session.breakStartedAt : null, breakType: onBreak ? session.breakType : null, policy });
        } else {
          const r = await monitoringFetch("/api/monitoring/session/start", { device: device() });
          setTracker({ sessionId: r.sessionId, loginAt: Date.now(), status: "active", breakStartedAt: null, breakType: null, policy });
          if (r.checkedIn) toast.success("Checked in", r.lateMinutes ? `You're ${r.lateMinutes} min late today.` : "Your attendance for today is recorded.");
        }
        intervalStart = Date.now(); counters = empty();
        scheduleBatches(policy?.activityIntervalSeconds === 5 ? 5_000 : BATCH_MS);
      } catch (e) {
        // Office GPS verification is on: the location screen takes over and calls begin() again once verified.
        if (e instanceof ApiError && e.code === "LOCATION_REQUIRED") setTracker({ status: "location", error: e.message });
        else setTracker({ status: "error", error: e instanceof Error ? e.message : "Monitoring could not start." });
      }
    }

    async function sendBatch() {
      const { sessionId, status } = getTracker();
      const now = Date.now();
      const startMs = intervalStart; intervalStart = now;
      const payload = counters; counters = empty();
      if (stopped || !sessionId || status === "on_break" || status === "starting") return; // breaks are not activity
      // Idle = the part of this interval after the idle threshold without input.
      const idleFrom = Math.max(startMs, lastInteraction + idleAfterMs());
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
      catch (e) {
        if (e instanceof Error && /Session (ended|not found)/.test(e.message)) void begin();
        else if (e instanceof Error && /UNAUTHORIZED/.test(e.message)) setTracker({ status: "error", error: "You were signed out on this device. Sign in again." });
      }
    }

    document.addEventListener("mousedown", onMouse);
    document.addEventListener("dblclick", onDouble);
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousemove", onMove, { passive: true });
    document.addEventListener("scroll", onScroll, { passive: true, capture: true });
    registerRestart(() => { if (!stopped) void begin(); });
    void begin();
    scheduleBatches(BATCH_MS);
    timers.push(setInterval(heartbeat, HEARTBEAT_MS), setInterval(checkReminders, 15_000));

    return () => {
      stopped = true;
      registerRestart(null);
      timers.forEach(clearInterval);
      if (batchTimer) clearInterval(batchTimer);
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
