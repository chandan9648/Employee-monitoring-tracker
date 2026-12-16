"use client";
import { useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { toast } from "@/components/ui/feedback";
import { useNow } from "@/components/monitoring/SessionChip";
import { type BreakType, endBreak, startBreak, useTracker } from "@/lib/monitoring/tracker-store";
import { fmtClock, fmtDur } from "@/lib/format";

export const BREAK_META: Record<BreakType, { label: string; icon: string }> = {
  lunch: { label: "Lunch", icon: "restaurant" },
  tea: { label: "Tea", icon: "local_cafe" },
  personal: { label: "Personal", icon: "self_improvement" }
};

/** Start a typed break or end the current one, with a live timer measured against the break's limit. */
export function BreakControl({ onChange, compact = false }: { onChange?: () => void; compact?: boolean }) {
  const t = useTracker();
  const now = useNow();
  const [busy, setBusy] = useState<BreakType | "end" | null>(null);
  const onBreak = t.status === "on_break";
  const ready = !!t.sessionId && t.status !== "starting" && t.status !== "error";

  async function begin(type: BreakType) {
    setBusy(type);
    try {
      const r = await startBreak(type);
      const usedMin = Math.round(r.usedTodaySeconds / 60);
      toast.info(`${BREAK_META[type].label} break started`, `Limit ${r.limitMinutes} min. Used today: ${usedMin} of ${r.dailyLimitMinutes} min.`);
      if (usedMin >= r.dailyLimitMinutes) toast.warning("Daily break limit already reached", "This break still counts — let your manager know if you need extra time.");
      onChange?.();
    } catch (e) { toast.error("Couldn’t start the break", e instanceof Error ? e.message : undefined); }
    finally { setBusy(null); }
  }
  async function finish() {
    setBusy("end");
    try { const r = await endBreak(); toast.success("Welcome back", `${BREAK_META[r.type]?.label || "Break"} lasted ${fmtDur(r.breakSeconds)}.`); onChange?.(); }
    catch (e) { toast.error("Couldn’t end the break", e instanceof Error ? e.message : undefined); }
    finally { setBusy(null); }
  }

  if (onBreak && t.breakStartedAt) {
    const type = t.breakType || "personal";
    const elapsed = (now - t.breakStartedAt) / 1000;
    const limit = (t.policy?.breakLimits[type] || 0) * 60;
    const over = limit > 0 && elapsed > limit;
    return <div className={`rounded-xl border p-4 ${over ? "border-rose-500/40 bg-rose-500/5" : "border-accent/40 bg-accent-soft"}`}>
      <div className="flex flex-wrap items-center gap-4">
        <span className="grid h-11 w-11 place-items-center rounded-xl bg-accent text-white"><Icon name={BREAK_META[type].icon} size={24} /></span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">{BREAK_META[type].label} break</p>
          <p className={`font-mono text-2xl font-semibold tabular-nums ${over ? "text-rose-600 dark:text-rose-400" : ""}`}>{fmtClock(elapsed)}</p>
        </div>
        <button onClick={() => void finish()} disabled={busy === "end"} className="btn btn-success !px-4 !py-2.5"><Icon name="play_arrow" size={20} />{busy === "end" ? "Ending…" : "End break"}</button>
      </div>
      {limit > 0 && <div className="mt-3">
        <div className="h-1.5 overflow-hidden rounded-full bg-surface-2"><div className={`h-full rounded-full transition-all ${over ? "bg-rose-500" : "bg-accent"}`} style={{ width: `${Math.min(100, (elapsed / limit) * 100)}%` }} /></div>
        <p className="mt-1 text-xs text-muted">{over ? `${fmtDur(elapsed - limit)} over the ${limit / 60}-minute limit` : `${fmtDur(limit - elapsed)} left of ${limit / 60} min`}</p>
      </div>}
    </div>;
  }

  return <div>
    {!compact && <p className="mb-2 text-sm text-muted">Stepping away? Start a break so it isn’t counted as idle time.</p>}
    <div className="grid grid-cols-3 gap-2">
      {(Object.keys(BREAK_META) as BreakType[]).map(type => <button key={type} disabled={!ready || !!busy} onClick={() => void begin(type)}
        className="group flex flex-col items-center gap-1 rounded-xl border border-line bg-surface px-2 py-3 text-sm font-medium transition hover:border-accent hover:bg-accent-soft disabled:cursor-not-allowed disabled:opacity-50">
        <Icon name={BREAK_META[type].icon} size={22} className="text-accent-fg" />
        {busy === type ? "Starting…" : BREAK_META[type].label}
        {t.policy && <span className="text-[11px] font-normal text-subtle">{t.policy.breakLimits[type]} min</span>}
      </button>)}
    </div>
    {!ready && <p className="mt-2 text-xs text-subtle">{t.status === "error" ? t.error || "Monitoring isn’t connected." : t.status === "location" ? "Verify your office location to start work." : "Starting your session…"}</p>}
  </div>;
}
