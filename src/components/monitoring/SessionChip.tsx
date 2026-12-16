"use client";
import { useEffect, useState } from "react";
import { StatusBadge } from "@/components/ui/ui";
import { useTracker } from "@/lib/monitoring/tracker-store";
import { fmtClock } from "@/lib/format";

/** Ticks every second; returns Date.now(). */
export function useNow(ms = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}

/** Compact live status + session timer for the top bar. */
export function SessionChip() {
  const t = useTracker();
  const now = useNow();
  if (t.status === "starting" || t.status === "stopped" || t.status === "location") return null;
  if (t.status === "error") return <span className="hidden sm:inline"><StatusBadge status="disconnected" /></span>;
  return <div className="hidden items-center gap-2 rounded-lg border border-line px-2.5 py-1.5 sm:flex">
    <StatusBadge status={t.status} />
    <span className="font-mono text-xs tabular-nums text-muted" title="Time since sign-in">{t.loginAt ? fmtClock((now - t.loginAt) / 1000) : "—"}</span>
  </div>;
}
