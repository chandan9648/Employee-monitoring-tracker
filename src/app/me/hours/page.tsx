"use client";
import { useState } from "react";
import { Card, Empty, ErrorBox, PageHeader, Segmented, StatCard, StatusBadge } from "@/components/ui/ui";
import { PageSkeleton } from "@/components/ui/feedback";
import { StackedBars } from "@/components/employee/EmployeeCharts";
import { hoursFmt } from "@/components/employee/meta";
import { useApi } from "@/lib/useApi";
import { fmtDur, fmtT } from "@/lib/format";
import type { AttendanceDay, PerfResp, Shift } from "@/types/employee";

type View = PerfResp["view"];
type Att = { month: string; today: string; shift: Shift; expectedDailyHours: number; days: AttendanceDay[]; summary: { workedSeconds: number } };

export default function WorkingHoursPage() {
  const [view, setView] = useState<View>("daily");
  const perf = useApi<PerfResp>(`/api/employee/performance?view=${view}`);
  const week = useApi<PerfResp>("/api/employee/performance?view=weekly");
  const att = useApi<Att>("/api/employee/attendance");

  if (!att.data || !week.data) return att.error || week.error ? <ErrorBox {...(att.error || week.error)!} /> : <PageSkeleton />;
  const a = att.data;
  const today = a.days.find(d => d.date === a.today);
  const thisWeek = week.data.series[week.data.series.length - 1];
  const expected = a.expectedDailyHours * 3600;
  const log = a.days.filter(d => d.date <= a.today && (d.workedSeconds > 0 || d.status === "absent" || d.status === "leave")).reverse();
  const hours = (s: number) => Math.round(s / 360) / 10;

  return <div className="space-y-6">
    <PageHeader title="Working Hours" subtitle={`Working time = active + idle while signed in; breaks are excluded. Expected ${a.expectedDailyHours}h per day, shift ${a.shift.start}–${a.shift.end}.`} />

    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <StatCard icon="today" tone="blue" label="Today" value={fmtDur(today?.workedSeconds || 0)} sub={`${Math.min(100, Math.round(((today?.workedSeconds || 0) / expected) * 100))}% of ${a.expectedDailyHours}h`} />
      <StatCard icon="date_range" tone="green" label="This week" value={fmtDur(thisWeek?.workedSeconds || 0)} sub={`${thisWeek?.daysWorked || 0} days worked`} />
      <StatCard icon="calendar_month" tone="violet" label="This month" value={fmtDur(a.summary.workedSeconds)} sub={`${a.days.filter(d => d.workedSeconds > 0).length} days worked`} />
      <StatCard icon="avg_time" tone="amber" label="Average per day" value={fmtDur(week.data.totals.avgPerDaySeconds)} sub="Over the last 12 weeks" />
    </div>

    <Card title="Hours worked" icon="bar_chart" actions={<Segmented value={view} onChange={setView} options={[["daily", "Daily · 30d"], ["weekly", "Weekly · 12w"], ["monthly", "Monthly · 6m"]]} />}>
      {!perf.data ? <div className="h-72" /> : perf.data.totals.workedSeconds
        ? <StackedBars ariaLabel={`${view} working hours`} labels={perf.data.series.map(s => s.label)} format={v => `${Math.round(v * 10) / 10}h`}
            series={[{ label: "Active", slot: 1, data: perf.data.series.map(s => hours(s.activeSeconds)) }, { label: "Idle", slot: 2, data: perf.data.series.map(s => hours(s.idleSeconds)) }, { label: "Break", slot: 3, data: perf.data.series.map(s => hours(s.breakSeconds)) }]} />
        : <Empty icon="bar_chart" title="No hours recorded in this period" />}
      {perf.data && <p className="mt-3 text-xs text-subtle">Total {hoursFmt(perf.data.totals.workedSeconds)} worked over {perf.data.totals.daysWorked} days ({perf.data.from} → {perf.data.to}); breaks {hoursFmt(perf.data.totals.breakSeconds)}.</p>}
    </Card>

    <Card title={`Daily log — ${new Date(`${a.month}-01T00:00:00Z`).toLocaleString([], { month: "long", year: "numeric", timeZone: "UTC" })}`} icon="list_alt" bodyClass="p-0">
      {log.length ? <div className="overflow-x-auto"><table className="table">
        <thead><tr><th>Date</th><th>Status</th><th>First login</th><th>Last logout</th><th>Span</th><th>Worked</th><th>Break</th><th>vs expected</th></tr></thead>
        <tbody>{log.map(d => {
          const diff = d.workedSeconds - expected;
          return <tr key={d.date}>
            <td className="whitespace-nowrap font-medium">{new Date(`${d.date}T00:00:00Z`).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })}</td>
            <td><StatusBadge status={d.status} /></td><td>{fmtT(d.checkInAt)}</td><td>{fmtT(d.checkOutAt)}</td>
            <td className="text-muted">{d.checkInAt && d.checkOutAt ? fmtDur((d.checkOutAt - d.checkInAt) / 1000) : "—"}</td>
            <td className="font-medium">{d.workedSeconds ? fmtDur(d.workedSeconds) : "—"}</td><td>{d.breakSeconds ? fmtDur(d.breakSeconds) : "—"}</td>
            <td>{d.workedSeconds && d.date !== a.today ? <span className={diff >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-accent-fg"}>{diff >= 0 ? "+" : "−"}{fmtDur(Math.abs(diff))}</span> : "—"}</td>
          </tr>;
        })}</tbody>
      </table></div> : <Empty icon="list_alt" title="No working days yet this month" />}
    </Card>
  </div>;
}
