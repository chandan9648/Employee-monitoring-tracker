"use client";
import { useState } from "react";
import Link from "next/link";
import { Icon } from "@/components/ui/Icon";
import { Avatar, Card, Empty, ErrorBox, PageHeader, Segmented, StatCard, StatusBadge } from "@/components/ui/ui";
import { PageSkeleton } from "@/components/ui/feedback";
import { ActivityChart } from "@/components/charts/Charts";
import { StackedBars } from "@/components/employee/EmployeeCharts";
import { useAdmin } from "@/components/admin/AdminShell";
import { HBars, RangeFilter, hrs, useRange } from "@/components/admin/kit";
import { useApi } from "@/lib/useApi";
import { fmtDT, fmtDur } from "@/lib/format";

type Day = { date: string; present: number; halfDay: number; absent: number; active: number; idle: number; breakSeconds: number };
type Dash = {
  today: string; range: { from: string; to: string };
  stats: { totalEmployees: number; present: number; absent: number; onLeave: number; online: number; active: number; idle: number; onBreak: number; disconnected: number; late: number; early: number; workedTodaySeconds: number; pendingLeave: number; pendingCorrections: number; workingToday: boolean };
  hourly: { label: string; active: number; idle: number }[]; daily: Day[];
  trend: { label: string; present: number; halfDay: number; absent: number; workedSeconds: number }[] | null;
  perEmployee: { uid: string; name: string; workedSeconds: number; breakSeconds: number }[];
  breakByType: Record<string, number>; modules: { name: string; seconds: number }[]; departments: { name: string; count: number }[];
  recentActivity: { id: string; uid: string | null; name: string; status: string; loginAt: number | null; logoutAt: number | null; logoutReason: string | null; device: { browser?: string; os?: string } | null }[];
};
const short = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString([], { day: "numeric", month: "short" });

export default function AdminDashboard() {
  const { can } = useAdmin();
  const range = useRange("7d");
  const [trend, setTrend] = useState<"daily" | "weekly" | "monthly">("daily");
  const r = useApi<Dash>(`/api/admin/dashboard?${range.qs}${trend !== "daily" ? `&trend=${trend}` : ""}`, { refreshMs: 60_000 });
  const d = r.data;
  if (!d) return r.error ? <ErrorBox {...r.error} /> : <PageSkeleton cards={8} />;
  const s = d.stats;
  const attendanceSeries = trend === "daily" || !d.trend
    ? { labels: d.daily.map(x => short(x.date)), present: d.daily.map(x => x.present), half: d.daily.map(x => x.halfDay), absent: d.daily.map(x => x.absent) }
    : { labels: d.trend.map(x => x.label), present: d.trend.map(x => x.present), half: d.trend.map(x => x.halfDay), absent: d.trend.map(x => x.absent) };

  return <div className="space-y-6">
    <PageHeader title="Dashboard" subtitle={`Live workforce overview · ${new Date(`${d.today}T00:00:00`).toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" })}`}
      actions={<><RangeFilter r={range} /><button onClick={() => void r.reload()} className="btn btn-outline !py-1.5" aria-label="Refresh"><Icon name="refresh" size={18} className={r.loading ? "animate-spin" : ""} /></button></>} />

    <section aria-label="Today" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-6">
      <StatCard icon="group" tone="blue" label="Total employees" value={s.totalEmployees} sub="Active monitored staff" />
      <StatCard icon="how_to_reg" tone="green" label="Present today" value={s.present} sub={s.onLeave ? `${s.onLeave} on leave` : "Checked in or tracked"} />
      <StatCard icon="person_off" tone="rose" label="Absent today" value={s.workingToday ? s.absent : "—"} sub={s.workingToday ? "Not checked in, no leave" : "Not a working day"} />
      <StatCard icon="wifi" tone="blue" label="Online now" value={s.online} sub={s.disconnected ? `${s.disconnected} disconnected` : "Fresh heartbeat"} />
      <StatCard icon="bolt" tone="green" label="Active now" value={s.active} sub="Input in the last minute" />
      <StatCard icon="hourglass_empty" tone="amber" label="Idle now" value={s.idle} sub="No input past threshold" />
      <StatCard icon="coffee" tone="violet" label="On break" value={s.onBreak} />
      <StatCard icon="schedule" tone="amber" label="Late arrivals" value={s.late} sub="After shift start + grace" />
      <StatCard icon="logout" tone="amber" label="Early departures" value={s.early} sub="Signed out before shift end" />
      <StatCard icon="timer" tone="blue" label="Hours worked today" value={hrs(s.workedTodaySeconds)} sub={s.present ? `Avg ${fmtDur(s.workedTodaySeconds / s.present)} per person` : "No activity yet"} />
      <Link href="/admin/leaves?status=pending" className="block rounded-2xl focus-visible:outline-2 focus-visible:outline-brand"><StatCard icon="beach_access" tone="violet" label="Pending leave" value={s.pendingLeave} sub="Review →" /></Link>
      <Link href="/admin/attendance?tab=corrections" className="block rounded-2xl focus-visible:outline-2 focus-visible:outline-brand"><StatCard icon="edit_calendar" tone="rose" label="Pending corrections" value={s.pendingCorrections} sub="Review →" /></Link>
    </section>

    {!s.totalEmployees && <Card><Empty icon="group_add" title="No employees yet">Create employees in Employee Management. Their attendance and activity appear here once they sign in.
      {can("employees.create") && <div className="mt-4"><Link href="/admin/employees?new=1" className="btn btn-primary"><Icon name="person_add" size={18} />Add employee</Link></div>}</Empty></Card>}

    <div className="grid gap-6 xl:grid-cols-2">
      <Card title="Attendance" icon="event_available" actions={<Segmented value={trend} onChange={setTrend} options={[["daily", "Daily"], ["weekly", "Weekly"], ["monthly", "Monthly"]]} />}>
        <StackedBars ariaLabel="Employees present, half day and absent" labels={attendanceSeries.labels} format={v => `${Math.round(v)}`}
          series={[{ label: "Present", data: attendanceSeries.present, slot: 1 }, { label: "Half day", data: attendanceSeries.half, slot: 2 }, { label: "Absent", data: attendanceSeries.absent, slot: 3 }]} />
        <p className="mt-2 text-xs text-subtle">{trend === "daily" ? `${d.range.from} → ${d.range.to}` : trend === "weekly" ? "Last 12 weeks (employee-days)" : "Last 6 months (employee-days)"}</p>
      </Card>
      <Card title="Active vs idle time" icon="monitoring">
        <StackedBars ariaLabel="Active and idle hours per day" labels={d.daily.map(x => short(x.date))} format={v => `${v.toFixed(v < 10 ? 1 : 0)}h`}
          series={[{ label: "Active", data: d.daily.map(x => x.active / 3600), slot: 1 }, { label: "Idle", data: d.daily.map(x => x.idle / 3600), slot: 2 }]} />
      </Card>
    </div>

    <div className="grid gap-6 xl:grid-cols-3">
      <Card title="Activity today by hour" icon="timeline" className="xl:col-span-2">
        {d.hourly.some(h => h.active + h.idle) ? <ActivityChart series={d.hourly} hourly height={260} /> : <Empty icon="bar_chart" title="No activity yet today" />}
      </Card>
      <Card title="Department distribution" icon="corporate_fare">
        {d.departments.length ? <HBars ariaLabel="Employees per department" rows={d.departments.map(x => ({ label: x.name, value: x.count }))} format={v => `${Math.round(v)} people`} /> : <Empty icon="corporate_fare" title="No departments" />}
      </Card>
    </div>

    <div className="grid gap-6 xl:grid-cols-3">
      <Card title="Working hours (range)" icon="schedule" actions={can("performance.view") ? <Link href="/admin/performance" className="text-xs font-medium text-brand-fg hover:underline">Analytics →</Link> : undefined}>
        {d.perEmployee.some(x => x.workedSeconds) ? <HBars ariaLabel="Hours worked per employee" rows={d.perEmployee.filter(x => x.workedSeconds).slice(0, 10).map(x => ({ label: x.name, value: x.workedSeconds / 3600 }))} format={v => `${v.toFixed(1)}h`} />
          : <Empty icon="schedule" title="No hours in this range" />}
      </Card>
      <Card title="Break duration (range)" icon="coffee" actions={can("breaks.view") ? <Link href="/admin/breaks" className="text-xs font-medium text-brand-fg hover:underline">Breaks →</Link> : undefined}>
        {Object.values(d.breakByType).some(Boolean) ? <HBars slot={2} ariaLabel="Break minutes by type" rows={Object.entries(d.breakByType).map(([k, v]) => ({ label: k[0].toUpperCase() + k.slice(1), value: v / 60 }))} format={v => `${Math.round(v)} min`} />
          : <Empty icon="coffee" title="No breaks in this range" />}
      </Card>
      <Card title="CRM module usage (range)" icon="apps">
        {d.modules.length ? <HBars slot={3} ariaLabel="Active hours per CRM module" rows={d.modules.map(m => ({ label: m.name, value: m.seconds / 3600 }))} format={v => `${v.toFixed(1)}h`} /> : <Empty icon="apps" title="No module activity" />}
      </Card>
    </div>

    <Card title="Recent employee activity" icon="history" bodyClass="p-0" actions={can("monitoring.view") ? <Link href="/admin/monitoring" className="text-xs font-medium text-brand-fg hover:underline">Live monitoring →</Link> : undefined}>
      {!d.recentActivity.length ? <Empty icon="history" title="No sessions yet" /> : <ul className="divide-y divide-line">{d.recentActivity.map(a => <li key={a.id} className="flex items-center gap-3 px-5 py-3">
        <Avatar name={a.name} size={32} />
        <div className="min-w-0 flex-1">
          {a.uid ? <Link href={`/admin/employees/${a.uid}`} className="truncate text-sm font-medium hover:underline">{a.name}</Link> : <span className="text-sm font-medium">{a.name}</span>}
          <p className="truncate text-xs text-subtle">Signed in {fmtDT(a.loginAt)}{a.logoutAt ? ` · out ${fmtDT(a.logoutAt)}${a.logoutReason ? ` (${a.logoutReason.replace(/_/g, " ")})` : ""}` : ""}{a.device ? ` · ${[a.device.browser, a.device.os].filter(Boolean).join(" / ")}` : ""}</p>
        </div>
        <StatusBadge status={a.status} />
      </li>)}</ul>}
    </Card>
  </div>;
}
