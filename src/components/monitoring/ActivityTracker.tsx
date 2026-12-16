 "use client";
import { useEffect } from "react";
import { auth } from "@/lib/firebase/client";
import { onAuthStateChanged } from "firebase/auth";
import { monitoringFetch } from "@/lib/monitoring/client";

type Counters = { leftClicks:number; rightClicks:number; doubleClicks:number; keyboardInteractions:number; scrollEvents:number };
const empty = (): Counters => ({ leftClicks:0,rightClicks:0,doubleClicks:0,keyboardInteractions:0,scrollEvents:0 });

export function ActivityTracker() {
  useEffect(() => {
    let stopped = false;
    let sessionId = "";
    let lastInteraction = Date.now();
    let intervalStart = Date.now();
    let counters = empty();
    let heartbeatTimer: ReturnType<typeof setInterval> | undefined;
    let batchTimer: ReturnType<typeof setInterval> | undefined;

    const touch = () => { lastInteraction = Date.now(); };
    const onMouse = (e: MouseEvent) => { if (e.button === 0) counters.leftClicks++; if (e.button === 2) counters.rightClicks++; touch(); };
    const onDouble = () => { counters.doubleClicks++; touch(); };
    const onKey = () => { counters.keyboardInteractions++; touch(); };
    const onScroll = () => { counters.scrollEvents++; touch(); };
    const visibility = () => {};

    async function start() {
      if (!auth.currentUser) return;
      try {
        const ua = navigator.userAgent;
        const result = await monitoringFetch("/api/monitoring/session/start", {
          device: { browser: /Edg/.test(ua) ? "Edge" : /Chrome/.test(ua) ? "Chrome" : /Firefox/.test(ua) ? "Firefox" : "Other",
            os: /Windows/.test(ua) ? "Windows" : /Mac/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "Other",
            deviceType: /Mobi/.test(ua) ? "mobile" : "desktop" }
        });
        sessionId = result.sessionId;
        document.addEventListener("mousedown", onMouse);
        document.addEventListener("dblclick", onDouble);
        document.addEventListener("keydown", onKey);
        document.addEventListener("scroll", onScroll, { passive: true, capture: true });
        document.addEventListener("visibilitychange", visibility);
        batchTimer = setInterval(async () => {
          if (stopped || !sessionId) return;
          const now = Date.now();
          const idle = Math.min(10, Math.floor((now - lastInteraction) / 1000));
          const payload = { ...counters };
          counters = empty();
          const startMs = intervalStart; intervalStart = now;
          try {
            await monitoringFetch("/api/monitoring/activity/batch", {
              sessionId, idempotencyKey: `${startMs}`,
              intervalStartMs: startMs, intervalEndMs: now,
              counters: payload, idleSeconds: idle, activeSeconds: Math.max(0, 10-idle),
              visibility: document.visibilityState === "visible" ? "visible" : "hidden",
              module: location.pathname.split("/")[1] || "crm"
            });
          } catch { /* Next interval retries fresh data; no sensitive events are queued. */ }
        }, 10000);
        heartbeatTimer = setInterval(() => {
          if (!stopped && sessionId) monitoringFetch("/api/monitoring/session/heartbeat", {
            sessionId, visibility: document.visibilityState === "visible" ? "visible" : "hidden"
          }).catch(()=>{});
        }, 10000);
      } catch (e) { console.error("Monitoring session could not start", e); }
    }

    const onBeforeUnload = () => {
      // Best-effort only. Server reconciles missing heartbeat; don't claim exact browser-close time.
      if (sessionId && navigator.sendBeacon) {
        const tokenPromise = auth.currentUser?.getIdToken();
        void tokenPromise; // Beacon cannot attach an Authorization header.
      }
    };
    const unsubscribeAuth = onAuthStateChanged(auth, (user) => { if (user && !sessionId) void start(); });
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      stopped = true;
      unsubscribeAuth();
      if (batchTimer) clearInterval(batchTimer);
      if (heartbeatTimer) clearInterval(heartbeatTimer);
      document.removeEventListener("mousedown", onMouse);
      document.removeEventListener("dblclick", onDouble);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("scroll", onScroll, true);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("beforeunload", onBeforeUnload);
      // Session is not ended on component unmount; navigation and refresh must not create false logout.
    };
  }, []);
  return null;
}
