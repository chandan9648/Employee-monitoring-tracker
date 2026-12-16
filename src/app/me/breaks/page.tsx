"use client";
import { useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { Card, Empty, ErrorBox, PageHeader, Segmented, StatCard } from "@/components/ui/ui";
import { PageSkeleton } from "@/components/ui/feedback";
import { BREAK_META, BreakControl } from "@/components/employee/BreakControl";
import { StackedBars } from "@/components/employee/EmployeeCharts";
import { useTracker } from "@/lib/monitoring/tracker-store";
import { useApi } from "@/lib/useApi";
import { fmtDur, fmtT } from "@/lib/format";
import type { BreakType } from "@/types/employee";

type Day = { date: string; totalSeconds: number; count: number; byType: Record<BreakType, number>; log: { id: string; type: BreakType; startAt: number; endAt: number; seconds: number }[] };
type Resp = { range: { from: string; to: string }; limits: Record<BreakType, number> & { dailyTotal: number }; today: Day | null; current: { type: BreakType; startedAt: number } | null; days: Day[]; totals: { seconds: number; count: number } };
const TYPES: BreakType[] = ["lunch", "tea", "personal"];

export default function BreaksPage() {
  const [preset, setPreset] = useState<"today" | "7d" | "30d">("7d");
  const tracker = useTracker();
  const r = useApi<Resp>(`/api/employee/breaks?preset=${preset}`, { deps: [tracker.version] });
  const today = useApi<Resp>("/api/employee/breaks?preset=today", { deps: [tracker.version] });
  if (!r.data || !today.data) return r.error || today.error ? <ErrorBox {...(r.error || today.error)!} /> : <PageSkeleton />;
  const { limits } = r.data;
  const t = today.data.today;
  const used = t?.totalSeconds || 0;
  const chartDays = [...r.data.days].reverse();
  const log = r.data.days.flatMap(d => d.log);

  return <div className="space-y-6">
    <PageHeader title="Break Management" subtitle="Breaks pause activity tracking, so they never count as idle time. Limits are reminders — a break is never blocked." />

    <div className="grid gap-6 xl:grid-cols-3">
      <Card title={tracker.status === "on_break" ? "You’re on a break" : "Take a break"} icon="coffee" className="xl:col-span-1"><BreakControl onChange={() => { void r.reload(); void today.reload(); }} /></Card>
      <Card title="Today’s breaks vs limits" icon="timer" className="xl:col-span-2">
        <div className="grid gap-5 sm:grid-cols-2">
          {[...TYPES.map(type => ({ key: type, label: `${BREAK_META[type].label} break`, icon: BREAK_META[type].icon, usedS: t?.byType[type] || 0, limit: limits[type] })),
            { key: "total", label: "All breaks today", icon: "functions", usedS: used, limit: limits.dailyTotal }].map(x => {
            const over = x.usedS > x.limit * 60;
            return <div key={x.key}>
              <div className="mb-1.5 flex items-center justify-between text-sm"><span className="flex items-center gap-1.5 font-medium"><Icon name={x.icon} size={18} className="text-accent-fg" />{x.label}</span>
                <span className={over ? "font-medium text-rose-600 dark:text-rose-400" : "text-muted"}>{fmtDur(x.usedS)} / {x.limit}m</span></div>
              <div className="h-2.5 overflow-hidden rounded-full bg-surface-2"><div className={`h-full rounded-full ${over ? "bg-rose-500" : "bg-accent"}`} style={{ width: `${Math.min(100, (x.usedS / (x.limit * 60 || 1)) * 100)}%` }} /></div>
              {x.key !== "total" && <p className="mt-1 text-xs text-subtle">Limit {x.limit} min per break</p>}
            </div>;
          })}
        </div>
      </Card>
    </div>

    <div className="grid gap-4 sm:grid-cols-3">
      <StatCard icon="coffee" tone="violet" label="Breaks today" value={t?.count || 0} sub={fmtDur(used)} />
      <StatCard icon="date_range" tone="blue" label={`Breaks · ${preset === "today" ? "today" : preset === "7d" ? "7 days" : "30 days"}`} value={r.data.totals.count} sub={fmtDur(r.data.totals.seconds)} />
      <StatCard icon="avg_time" tone="amber" label="Average break" value={r.data.totals.count ? fmtDur(r.data.totals.seconds / r.data.totals.count) : "—"} />
    </div>

    <Card title="Break history" icon="history" actions={<Segmented value={preset} onChange={setPreset} options={[["today", "Today"], ["7d", "7 days"], ["30d", "30 days"]]} />}>
      {r.data.totals.count ? <>
        {preset !== "today" && <StackedBars ariaLabel="Break minutes per day by type" height={220} labels={chartDays.map(d => d.date.slice(5))} format={v => `${Math.round(v)}m`}
          series={TYPES.map((type, i) => ({ label: BREAK_META[type].label, slot: (i + 1) as 1 | 2 | 3, data: chartDays.map(d => Math.round(d.byType[type] / 6) / 10) }))} />}
        <div className="-mx-5 -mb-5 mt-4 max-h-96 overflow-auto border-t border-line"><table className="table">
          <thead className="sticky top-0 bg-surface"><tr><th>Date</th><th>Type</th><th>Start</th><th>End</th><th>Duration</th><th>Limit</th></tr></thead>
          <tbody>{log.map(b => { const over = b.seconds > limits[b.type] * 60; return <tr key={b.id}>
            <td className="whitespace-nowrap">{new Date(b.startAt).toLocaleDateString([], { day: "numeric", month: "short" })}</td>
            <td><span className="inline-flex items-center gap-1.5"><Icon name={BREAK_META[b.type]?.icon || "coffee"} size={16} className="text-accent-fg" />{BREAK_META[b.type]?.label || b.type}</span></td>
            <td>{fmtT(b.startAt)}</td><td>{fmtT(b.endAt)}</td><td className={over ? "font-medium text-rose-600 dark:text-rose-400" : ""}>{fmtDur(b.seconds)}</td>
            <td className="text-muted">{over ? `+${fmtDur(b.seconds - limits[b.type] * 60)} over` : "Within"}</td>
          </tr>; })}</tbody>
        </table></div>
      </> : <Empty icon="coffee" title="No breaks in this period">Breaks you take appear here with their type and duration.</Empty>}
    </Card>
  </div>;
}
