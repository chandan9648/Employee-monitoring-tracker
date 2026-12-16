"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { Icon } from "@/components/ui/Icon";
import { Card, Empty, ErrorBox, PageHeader, Pill, StatCard, type Tone } from "@/components/ui/ui";
import { PageSkeleton } from "@/components/ui/feedback";
import { TrendLines } from "@/components/employee/EmployeeCharts";
import { useAdmin } from "@/components/admin/AdminShell";
import { DepartmentSelect, ExportButtons, HBars, Pagination, RangeFilter, SearchInput, SortTh, TableWrap, Tabs, hrs, pctTxt, sortRows, usePaged, useRange } from "@/components/admin/kit";
import { useApi } from "@/lib/useApi";
import { fmtDur } from "@/lib/format";

type Emp = { uid: string; employeeId: string; name: string; department: string; designation: string; workedSeconds: number; activeSeconds: number; idleSeconds: number; breakSeconds: number; overtimeSeconds: number; daysWorked: number; avgPerDaySeconds: number; attendancePercent: number | null; focusRatio: number | null; hoursPercent: number | null; taskCompletion: number | null; tasksTotal: number; tasksCompleted: number; onTimeRate: number | null; score: number | null };
type Dep = { name: string; headcount: number; workedSeconds: number; avgWorkedSeconds: number; attendancePercent: number | null; focusRatio: number | null; taskCompletion: number | null; score: number | null };
type Resp = {
  range: { from: string; to: string; days: number }; employees: Emp[]; departments: Dep[]; modules: { name: string; seconds: number }[];
  trend: { date: string; activeSeconds: number; idleSeconds: number; avgWorkedSeconds: number; focusRatio: number | null }[];
  team: { score: number | null; attendancePercent: number | null; focusRatio: number | null; taskCompletion: number | null; workedSeconds: number };
  formula: { weights: { attendance: number; focus: number; hours: number; tasks: number }; expectedDailyHours: number };
};
type SortKey = "name" | "score" | "attendancePercent" | "focusRatio" | "hoursPercent" | "taskCompletion" | "workedSeconds" | "avgPerDaySeconds";
const scoreTone = (s: number | null): Tone => (s === null ? "slate" : s >= 80 ? "green" : s >= 60 ? "blue" : s >= 40 ? "amber" : "rose");

export default function PerformanceAnalytics() {
  const { can } = useAdmin();
  const range = useRange("30d");
  const [dep, setDep] = useState("");
  const [tab, setTab] = useState<"employees" | "departments" | "trends">("employees");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" }>({ key: "score", dir: "desc" });
  const r = useApi<Resp>(`/api/admin/performance?${range.qs}${dep ? `&department=${encodeURIComponent(dep)}` : ""}`);
  const rows = useMemo(() => sortRows((r.data?.employees || []).filter(e => !q || `${e.name} ${e.employeeId}`.toLowerCase().includes(q.toLowerCase())), sort.key, sort.dir), [r.data, q, sort]);
  const paged = usePaged(rows, 25);
  if (!r.data) return r.error ? <ErrorBox {...r.error} /> : <PageSkeleton cards={5} />;
  const { team, formula: F } = r.data;
  const th = (k: SortKey, l: string) => <SortTh k={k} label={l} sort={sort} setSort={setSort} />;
  return <div className="space-y-6">
    <PageHeader title="Performance Analytics" subtitle={`${r.data.range.from} → ${r.data.range.to} · ${r.data.range.days} days`}
      actions={<div className="flex flex-wrap items-center gap-2"><RangeFilter r={range} /><DepartmentSelect value={dep} onChange={setDep} /><ExportButtons type="productivity" filters={{ ...range.params, department: dep || undefined }} /></div>} />
    <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
      <StatCard icon="insights" tone="violet" label="Team score" value={team.score ?? "—"} sub="average of employee scores" />
      <StatCard icon="event_available" tone="green" label="Attendance" value={pctTxt(team.attendancePercent)} />
      <StatCard icon="bolt" tone="blue" label="Active share" value={pctTxt(team.focusRatio)} sub="active ÷ (active + idle)" />
      <StatCard icon="task_alt" tone="amber" label="Task completion" value={pctTxt(team.taskCompletion)} />
      <StatCard icon="schedule" tone="slate" label="Total worked" value={hrs(team.workedSeconds)} />
    </div>

    <Card title="How the score is calculated" icon="functions">
      <p className="text-sm text-muted">Each part is a percentage from 0 to 100. The score is their weighted average; a part with no data (e.g. no tasks assigned) is left out and the other weights are scaled up. Mouse clicks and keyboard counts are <b>not</b> part of the score.</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {([["Attendance", F.weights.attendance, "Present days ÷ working days (half day counts ½)"], ["Active share", F.weights.focus, "Active time ÷ (active + idle) time"], ["Hours", F.weights.hours, `Worked ÷ expected (${F.expectedDailyHours}h × working days), capped at 100`], ["Tasks", F.weights.tasks, "Tasks completed ÷ tasks due or assigned"]] as const).map(([l, w, d]) =>
          <div key={l} className="rounded-xl border border-line p-3"><p className="flex items-center justify-between text-sm font-medium">{l}<Pill tone="violet">{w}%</Pill></p><p className="mt-1 text-xs text-subtle">{d}</p></div>)}
      </div>
      {can("settings.manage") && <Link href="/admin/settings?tab=monitoring" className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-brand-fg hover:underline"><Icon name="tune" size={14} />Change weights</Link>}
    </Card>

    <Tabs value={tab} onChange={setTab} tabs={[{ id: "employees", label: "Employees", icon: "group" }, { id: "departments", label: "Departments", icon: "corporate_fare" }, { id: "trends", label: "Trends & modules", icon: "trending_up" }]} />

    {tab === "employees" && <Card bodyClass="p-0" title="Employee comparison" icon="leaderboard" actions={<SearchInput value={q} onChange={setQ} />}>
      {!rows.length ? <Empty icon="group" title="No employees" /> : <><TableWrap><table className="table">
        <thead><tr>{th("name", "Employee")}{th("score", "Score")}{th("attendancePercent", "Attendance")}{th("focusRatio", "Active share")}{th("hoursPercent", "Hours")}{th("taskCompletion", "Tasks")}{th("workedSeconds", "Worked")}{th("avgPerDaySeconds", "Avg / day")}<th>Overtime</th></tr></thead>
        <tbody>{paged.items.map(e => <tr key={e.uid}>
          <td><Link href={`/admin/employees/${e.uid}`} className="font-medium hover:underline">{e.name}</Link><p className="text-xs text-subtle">{[e.designation, e.department].filter(Boolean).join(" · ") || "—"}</p></td>
          <td><Pill tone={scoreTone(e.score)}>{e.score ?? "—"}</Pill></td>
          <td>{pctTxt(e.attendancePercent)}</td><td>{pctTxt(e.focusRatio)}</td><td>{pctTxt(e.hoursPercent)}</td>
          <td>{e.tasksTotal ? <>{pctTxt(e.taskCompletion)}<p className="text-[11px] text-subtle">{e.tasksCompleted}/{e.tasksTotal}{e.onTimeRate !== null ? ` · ${e.onTimeRate}% on time` : ""}</p></> : "—"}</td>
          <td>{hrs(e.workedSeconds)}<p className="text-[11px] text-subtle">{e.daysWorked} days</p></td><td>{fmtDur(e.avgPerDaySeconds)}</td><td>{e.overtimeSeconds ? hrs(e.overtimeSeconds) : "—"}</td>
        </tr>)}</tbody></table></TableWrap><Pagination {...paged} label="employees" /></>}
    </Card>}

    {tab === "departments" && <div className="grid gap-6 xl:grid-cols-3">
      <Card title="Score by department" icon="bar_chart">{r.data.departments.some(d => d.score !== null) ? <HBars ariaLabel="Average score by department" rows={r.data.departments.filter(d => d.score !== null).map(d => ({ label: d.name || "Unassigned", value: d.score! }))} format={v => v.toFixed(0)} /> : <Empty icon="bar_chart" title="No scores yet" />}</Card>
      <Card className="xl:col-span-2" bodyClass="p-0" title="Department comparison" icon="corporate_fare">
        {!r.data.departments.length ? <Empty icon="corporate_fare" title="No departments" /> : <TableWrap><table className="table">
          <thead><tr><th>Department</th><th>Headcount</th><th>Score</th><th>Attendance</th><th>Active share</th><th>Tasks</th><th>Worked</th><th>Avg / person</th></tr></thead>
          <tbody>{r.data.departments.map(d => <tr key={d.name}><td className="font-medium">{d.name || "Unassigned"}</td><td>{d.headcount}</td><td><Pill tone={scoreTone(d.score)}>{d.score ?? "—"}</Pill></td><td>{pctTxt(d.attendancePercent)}</td><td>{pctTxt(d.focusRatio)}</td><td>{pctTxt(d.taskCompletion)}</td><td>{hrs(d.workedSeconds)}</td><td>{hrs(d.avgWorkedSeconds)}</td></tr>)}</tbody>
        </table></TableWrap>}
      </Card>
    </div>}

    {tab === "trends" && <div className="grid gap-6 xl:grid-cols-3">
      <Card className="xl:col-span-2" title="Average hours worked per person" icon="trending_up">
        <TrendLines ariaLabel="Average hours worked per person per day" labels={r.data.trend.map(t => t.date.slice(5))} format={v => `${v.toFixed(1)}h`}
          target={{ value: F.expectedDailyHours, label: `Expected ${F.expectedDailyHours}h` }} series={[{ label: "Avg worked", data: r.data.trend.map(t => t.avgWorkedSeconds ? t.avgWorkedSeconds / 3600 : null), slot: 1 }]} />
      </Card>
      <Card title="Active share per day" icon="bolt">
        <TrendLines ariaLabel="Team active share per day" labels={r.data.trend.map(t => t.date.slice(5))} format={v => `${v.toFixed(0)}%`} max={100} series={[{ label: "Active share", data: r.data.trend.map(t => t.focusRatio), slot: 2 }]} height={220} />
      </Card>
      <Card className="xl:col-span-3" title="Time by CRM module" icon="apps">
        {!r.data.modules.length ? <Empty icon="apps" title="No module data in this range" /> : <HBars ariaLabel="Hours by CRM module" rows={r.data.modules.slice(0, 12).map(m => ({ label: `/${m.name}`, value: m.seconds / 3600 }))} format={v => `${v.toFixed(1)}h`} />}
      </Card>
    </div>}
  </div>;
}
