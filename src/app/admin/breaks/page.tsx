"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { Icon } from "@/components/ui/Icon";
import { Alert, Avatar, Card, Empty, ErrorBox, PageHeader, Pill, StatCard } from "@/components/ui/ui";
import { PageSkeleton, Skeleton } from "@/components/ui/feedback";
import { StackedBars } from "@/components/employee/EmployeeCharts";
import { useAdmin } from "@/components/admin/AdminShell";
import { DepartmentSelect, ExportButtons, Meter, Pagination, RangeFilter, SortTh, TableWrap, Tabs, hrs, sortRows, todayLocal, usePaged, useRange } from "@/components/admin/kit";
import { useApi } from "@/lib/useApi";
import { fmtDur, fmtT } from "@/lib/format";

const TYPES = ["lunch", "tea", "personal"] as const;
type Limits = { lunch: number; tea: number; personal: number; dailyTotal: number };
type Day = {
  date: string; today: string; limits: Limits;
  active: { uid: string; name: string; department: string; type: string; startedAt: number; minutes: number; limit: number | null; over: boolean }[];
  rows: { uid: string; employeeId: string; name: string; department: string; breaks: number; totalSeconds: number; byType: Record<string, number>; flags: string[] }[];
  log: { id: string; uid: string; name: string; type: string; startAt: number; endAt: number; seconds: number; over: boolean }[];
  totals: { onBreakNow: number; breaks: number; totalSeconds: number; excessive: number; byType: Record<string, number> };
};

export default function BreakManagement() {
  const { can } = useAdmin();
  const [tab, setTab] = useState<"day" | "reports">("day");
  return <div className="space-y-6">
    <PageHeader title="Break Management" subtitle="Breaks in progress, every break taken and checks against the break policy."
      actions={can("settings.manage") ? <Link href="/admin/settings?tab=breaks" className="btn btn-outline"><Icon name="tune" size={18} />Break policy</Link> : undefined} />
    <Tabs value={tab} onChange={setTab} tabs={[{ id: "day", label: "Daily", icon: "coffee" }, { id: "reports", label: "Reports", icon: "summarize" }]} />
    {tab === "day" ? <DayView /> : <Reports />}
  </div>;
}

function DayView() {
  const [date, setDate] = useState(todayLocal());
  const [dep, setDep] = useState("");
  const [onlyOver, setOnlyOver] = useState(false);
  const isToday = date === todayLocal();
  const r = useApi<Day>(`/api/admin/breaks?date=${date}${dep ? `&department=${encodeURIComponent(dep)}` : ""}`, { refreshMs: isToday ? 20_000 : undefined });
  const rows = useMemo(() => (r.data?.rows || []).filter(x => !onlyOver || x.flags.length).sort((a, b) => b.flags.length - a.flags.length || b.totalSeconds - a.totalSeconds), [r.data, onlyOver]);
  const log = usePaged(r.data?.log || [], 20);
  if (!r.data) return r.error ? <ErrorBox {...r.error} /> : <PageSkeleton cards={4} />;
  const { limits: L, totals: T } = r.data;
  return <div className="space-y-6">
    <div className="flex flex-wrap items-center gap-2">
      <input type="date" className="input !w-auto !py-2" value={date} max={r.data.today} onChange={e => e.target.value && setDate(e.target.value)} aria-label="Date" />
      <DepartmentSelect value={dep} onChange={setDep} />
      <span className="ml-auto text-xs text-subtle">Policy: lunch {L.lunch} min · tea {L.tea} min · personal {L.personal} min · {L.dailyTotal} min a day in total</span>
    </div>
    <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
      <StatCard icon="coffee" tone="violet" label={isToday ? "On break now" : "Employees with breaks"} value={isToday ? T.onBreakNow : r.data.rows.length} />
      <StatCard icon="format_list_numbered" tone="blue" label="Breaks taken" value={T.breaks} />
      <StatCard icon="timer" tone="green" label="Total break time" value={hrs(T.totalSeconds)} sub={TYPES.map(k => `${k} ${fmtDur(T.byType[k] || 0)}`).join(" · ")} />
      <StatCard icon="warning" tone="rose" label="Over the limit" value={T.excessive} sub="employees" />
    </div>

    {isToday && <Card title="Breaks in progress" icon="pending" bodyClass="p-0">
      {!r.data.active.length ? <Empty icon="coffee" title="Nobody is on a break right now" /> : <TableWrap><table className="table">
        <thead><tr><th>Employee</th><th>Type</th><th>Started</th><th>Duration</th><th>Limit</th></tr></thead>
        <tbody>{r.data.active.map(a => <tr key={a.uid}>
          <td><Link href={`/admin/employees/${a.uid}`} className="flex items-center gap-2 hover:underline"><Avatar name={a.name} size={26} /><span className="font-medium">{a.name}</span></Link></td>
          <td className="capitalize">{a.type}</td><td>{fmtT(a.startedAt)}</td>
          <td className={a.over ? "font-semibold text-rose-600 dark:text-rose-400" : ""}>{a.minutes} min{a.over && <Icon name="warning" size={14} className="ml-1" />}</td>
          <td className="w-48">{a.limit !== null ? <Meter value={a.minutes} max={a.limit} label={`${a.minutes} of ${a.limit} min`} /> : "—"}</td>
        </tr>)}</tbody></table></TableWrap>}
    </Card>}

    {T.excessive > 0 && <Alert tone="rose">{T.excessive} employee{T.excessive > 1 ? "s" : ""} went over the break policy on {r.data.date}.</Alert>}

    <div className="grid gap-6 xl:grid-cols-2">
      <Card title="Per employee" icon="group" bodyClass="p-0" actions={<label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={onlyOver} onChange={e => setOnlyOver(e.target.checked)} />Only over the limit</label>}>
        {!rows.length ? <Empty icon="coffee" title="No breaks" /> : <TableWrap><table className="table">
          <thead><tr><th>Employee</th><th>Breaks</th>{TYPES.map(k => <th key={k} className="capitalize">{k}</th>)}<th>Total</th></tr></thead>
          <tbody>{rows.map(x => <tr key={x.uid}>
            <td><Link href={`/admin/employees/${x.uid}`} className="font-medium hover:underline">{x.name}</Link>{x.flags.map(f => <p key={f} className="text-[11px] font-medium text-rose-600 dark:text-rose-400">{f}</p>)}</td>
            <td>{x.breaks}</td>
            {TYPES.map(k => <td key={k} className={x.byType[k] > L[k] * 60 ? "font-semibold text-rose-600 dark:text-rose-400" : ""}>{fmtDur(x.byType[k])}</td>)}
            <td className="w-36"><Meter value={x.totalSeconds / 60} max={L.dailyTotal} label={fmtDur(x.totalSeconds)} /></td>
          </tr>)}</tbody></table></TableWrap>}
      </Card>
      <Card title="Break log" icon="list" bodyClass="p-0" actions={<ExportButtons type="breaks" filters={{ from: date, to: date, department: dep || undefined }} />}>
        {!log.total ? <Empty icon="list" title="No completed breaks" /> : <>
          <TableWrap><table className="table">
            <thead><tr><th>Employee</th><th>Type</th><th>Start</th><th>End</th><th>Duration</th></tr></thead>
            <tbody>{log.items.map(b => <tr key={`${b.uid}-${b.id}`}>
              <td>{b.name}</td><td className="capitalize">{b.type}</td><td>{fmtT(b.startAt)}</td><td>{fmtT(b.endAt)}</td>
              <td>{b.over ? <Pill tone="rose">{fmtDur(b.seconds)} · over</Pill> : fmtDur(b.seconds)}</td>
            </tr>)}</tbody></table></TableWrap>
          <Pagination {...log} label="breaks" /></>}
      </Card>
    </div>
  </div>;
}

type RepRow = { uid: string; employeeId: string; name: string; department: string; breaks: number; totalSeconds: number; byType: Record<string, number>; overDays: number; avgPerDaySeconds: number };
type RSort = "name" | "breaks" | "totalSeconds" | "overDays" | "avgPerDaySeconds";
function Reports() {
  const range = useRange("7d");
  const [dep, setDep] = useState("");
  const [sort, setSort] = useState<{ key: RSort; dir: "asc" | "desc" }>({ key: "totalSeconds", dir: "desc" });
  const r = useApi<{ range: { from: string; to: string }; limits: Limits; rows: RepRow[]; daily: Record<string, number | string>[] }>(`/api/admin/breaks/reports?${range.qs}${dep ? `&department=${encodeURIComponent(dep)}` : ""}`);
  const rows = useMemo(() => sortRows(r.data?.rows || [], sort.key, sort.dir), [r.data, sort]);
  const paged = usePaged(rows, 25);
  return <div className="space-y-6">
    <div className="flex flex-wrap items-center gap-2"><RangeFilter r={range} /><DepartmentSelect value={dep} onChange={setDep} /><div className="ml-auto"><ExportButtons type="breaks" filters={{ ...range.params, department: dep || undefined }} /></div></div>
    {r.error ? <ErrorBox {...r.error} /> : !r.data ? <Skeleton className="h-80 w-full" /> : <>
      <Card title="Break time per day" icon="bar_chart">
        <StackedBars ariaLabel="Break hours per day by type" labels={r.data.daily.map(d => String(d.date).slice(5))} format={v => `${v.toFixed(1)}h`}
          series={TYPES.map((k, i) => ({ label: k[0].toUpperCase() + k.slice(1), data: r.data!.daily.map(d => Number(d[k]) / 3600), slot: (i + 1) as 1 | 2 | 3 }))} />
      </Card>
      <Card title="Per employee" icon="group" bodyClass="p-0">
        {!rows.length ? <Empty icon="coffee" title="No employees" /> : <><TableWrap><table className="table">
          <thead><tr><SortTh k="name" label="Employee" sort={sort} setSort={setSort} /><SortTh k="breaks" label="Breaks" sort={sort} setSort={setSort} />{TYPES.map(k => <th key={k} className="capitalize">{k}</th>)}
            <SortTh k="totalSeconds" label="Total" sort={sort} setSort={setSort} /><SortTh k="avgPerDaySeconds" label="Avg / day" sort={sort} setSort={setSort} /><SortTh k="overDays" label="Days over limit" sort={sort} setSort={setSort} /></tr></thead>
          <tbody>{paged.items.map(x => <tr key={x.uid}>
            <td><Link href={`/admin/employees/${x.uid}`} className="font-medium hover:underline">{x.name}</Link><p className="text-xs text-subtle">{x.department || "—"}</p></td>
            <td>{x.breaks}</td>{TYPES.map(k => <td key={k}>{fmtDur(x.byType[k])}</td>)}<td className="font-medium">{fmtDur(x.totalSeconds)}</td><td>{fmtDur(x.avgPerDaySeconds)}</td>
            <td>{x.overDays ? <Pill tone="rose">{x.overDays}</Pill> : "0"}</td>
          </tr>)}</tbody></table></TableWrap><Pagination {...paged} label="employees" /></>}
      </Card>
    </>}
  </div>;
}
