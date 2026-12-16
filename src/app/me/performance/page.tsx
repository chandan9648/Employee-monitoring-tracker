"use client";
import { useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { Card, Empty, ErrorBox, PageHeader, Segmented, StatCard } from "@/components/ui/ui";
import { PageSkeleton } from "@/components/ui/feedback";
import { StackedBars, TrendLines } from "@/components/employee/EmployeeCharts";
import { hoursFmt } from "@/components/employee/meta";
import { useApi } from "@/lib/useApi";
import { fmtDur, fmtN, pct } from "@/lib/format";
import type { PerfResp } from "@/types/employee";

type View = PerfResp["view"];
const RANGE: Record<View, string> = { daily: "last 30 days", weekly: "last 12 weeks", monthly: "last 6 months" };

export default function PerformancePage() {
  const [view, setView] = useState<View>("daily");
  const r = useApi<PerfResp>(`/api/employee/performance?view=${view}`);
  const d = r.data;
  if (!d) return r.error ? <ErrorBox {...r.error} /> : <PageSkeleton />;
  const t = d.totals;
  const hrs = (s: number) => Math.round(s / 360) / 10;
  const has = t.workedSeconds > 0;

  return <div className="space-y-6">
    <PageHeader title="My Performance" subtitle={`Your trends for the ${RANGE[view]}. Every figure is plain recorded time — nothing is scored from clicks or key presses.`}
      actions={<Segmented value={view} onChange={setView} options={[["daily", "Daily"], ["weekly", "Weekly"], ["monthly", "Monthly"]]} />} />

    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      <StatCard icon="work_history" tone="blue" label="Hours worked" value={hoursFmt(t.workedSeconds)} sub={`${t.daysWorked} days · avg ${fmtDur(t.avgPerDaySeconds)}/day (target ${d.expectedDailyHours}h)`} />
      <StatCard icon="bolt" tone="green" label="Active share" value={t.focusRatio != null ? `${t.focusRatio}%` : "—"} sub={`Active ${hoursFmt(t.activeSeconds)} · idle ${hoursFmt(t.idleSeconds)}`} />
      <StatCard icon="event_available" tone="violet" label="Attendance" value={t.attendancePercent != null ? `${t.attendancePercent}%` : "—"} sub="Present + ½ half days ÷ working days" />
      <StatCard icon="task_alt" tone="amber" label="Task completion" value={d.tasks.completionRate != null ? `${d.tasks.completionRate}%` : "—"} sub={`${d.tasks.completed} of ${d.tasks.total} assigned tasks`} />
      <StatCard icon="alarm_on" tone="green" label="Completed on time" value={d.tasks.onTimeRate != null ? `${d.tasks.onTimeRate}%` : "—"} sub="Finished on or before the due date" />
      <StatCard icon="coffee" tone="slate" label="Break time" value={hoursFmt(t.breakSeconds)} sub={`${pct(t.breakSeconds, t.workedSeconds + t.breakSeconds)}% of time signed in`} />
    </div>

    <div className="grid gap-6 xl:grid-cols-2">
      <Card title={`Working hours (${view})`} icon="bar_chart">
        {has ? <StackedBars ariaLabel="Active and idle hours" labels={d.series.map(s => s.label)} format={v => `${Math.round(v * 10) / 10}h`}
          series={[{ label: "Active", slot: 1, data: d.series.map(s => hrs(s.activeSeconds)) }, { label: "Idle", slot: 2, data: d.series.map(s => hrs(s.idleSeconds)) }]} />
          : <Empty icon="bar_chart" title="No hours recorded yet" />}
      </Card>
      <Card title="Trends" icon="show_chart">
        {has ? <TrendLines ariaLabel="Attendance and active share trends" labels={d.series.map(s => s.label)} format={v => `${Math.round(v)}%`} max={100}
          series={[{ label: "Attendance %", slot: 1, data: d.series.map(s => s.attendancePercent ?? null) }, { label: "Active share %", slot: 2, data: d.series.map(s => s.focusRatio ?? null) }]} />
          : <Empty icon="show_chart" title="Trends appear once you have some history" />}
      </Card>
      <Card title="Average hours per working day" icon="avg_time">
        {has ? <TrendLines ariaLabel="Average hours per working day" labels={d.series.map(s => s.label)} format={v => `${Math.round(v * 10) / 10}h`}
          target={{ value: d.expectedDailyHours, label: `Target ${d.expectedDailyHours}h` }}
          series={[{ label: "Avg hours/day", slot: 1, data: d.series.map(s => s.daysWorked ? hrs(s.avgPerDaySeconds) : null) }]} />
          : <Empty icon="avg_time" title="No data yet" />}
      </Card>
      <Card title="CRM module usage" icon="apps">
        {d.modules.length ? <ul className="space-y-3">{d.modules.slice(0, 8).map(m => <li key={m.name}>
          <div className="mb-1 flex justify-between text-sm"><span className="font-medium">/{m.name}</span><span className="text-muted">{hoursFmt(m.activeSeconds)} · {pct(m.activeSeconds, t.activeSeconds)}%</span></div>
          <div className="h-2 overflow-hidden rounded-full bg-surface-2"><div className="h-full rounded-full" style={{ width: `${pct(m.activeSeconds, t.activeSeconds)}%`, background: "var(--chart-1)" }} /></div>
        </li>)}</ul> : <p className="text-sm text-muted">No module usage recorded.</p>}
      </Card>
    </div>

    <Card title="How these numbers are calculated" icon="info">
      <dl className="grid gap-4 text-sm sm:grid-cols-2">
        {[
          ["Hours worked", "Active + idle time while you’re signed in. Breaks are not included."],
          ["Active share", "Active ÷ (active + idle). Idle means no mouse, keyboard or scroll input for over a minute."],
          ["Attendance", "(Present days + ½ × half days) ÷ working days so far. Approved leave, weekends and holidays don’t count against you."],
          ["Task completion", "Completed tasks ÷ all tasks assigned to you. On-time = completed on or before the due date."]
        ].map(([k, v]) => <div key={k}><dt className="font-medium">{k}</dt><dd className="text-muted">{v}</dd></div>)}
      </dl>
      <p className="mt-4 flex items-start gap-2 rounded-lg bg-surface-2 p-3 text-xs text-muted"><Icon name="shield_lock" size={16} />
        For reference only, you made {fmtN(t.clicks)} clicks and {fmtN(t.keys)} key presses in this period. These counts are never used to rate you — thinking, reading and calls don’t make clicks.</p>
    </Card>
  </div>;
}
