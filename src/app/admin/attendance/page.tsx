"use client";
import { FormEvent, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Icon } from "@/components/ui/Icon";
import { Alert, Avatar, Card, Empty, ErrorBox, Modal, PageHeader, Pill, StatCard, StatusBadge } from "@/components/ui/ui";
import { PageSkeleton, Skeleton, toast } from "@/components/ui/feedback";
import { useAdmin } from "@/components/admin/AdminShell";
import { type AttDay, AttendanceEditModal, STATUS_LEGEND, statusCell } from "@/components/admin/AttendanceTools";
import { DepartmentSelect, EmployeeSelect, ExportButtons, Pagination, RangeFilter, SearchInput, SortTh, TableWrap, Tabs, hrs, pctTxt, sortRows, todayLocal, usePaged, useRange } from "@/components/admin/kit";
import { api, useApi } from "@/lib/useApi";
import { fmtDT, fmtDur, fmtT } from "@/lib/format";

type TabId = "daily" | "monthly" | "corrections" | "reports";
type DailyRow = AttDay & { id: string; uid: string; employeeId: string; name: string; department: string; designation: string; shift: string };
type Daily = { date: string; today: string; rows: DailyRow[]; totals: { employees: number; present: number; halfDay: number; absent: number; leave: number; late: number; early: number; workedSeconds: number; overtimeSeconds: number }; policy: { shift: { start: string; end: string; lateGraceMinutes: number }; presentMinHours: number; halfDayMinHours: number; overtimeAfterHours: number } };

export default function AttendanceManagement() {
  const sp = useSearchParams();
  const router = useRouter();
  const { can } = useAdmin();
  const initial = (["daily", "monthly", "corrections", "reports"] as TabId[]).find(t => t === sp.get("tab")) || "daily";
  const [tab, setTabState] = useState<TabId>(initial);
  const setTab = (t: TabId) => { setTabState(t); router.replace(`/admin/attendance${t === "daily" ? "" : `?tab=${t}`}`, { scroll: false }); };
  const pending = useApi<{ pending: number }>(can("attendance.approve") || can("attendance.view") ? "/api/admin/attendance/corrections?status=pending" : null);
  return <div className="space-y-6">
    <PageHeader title="Attendance Management" subtitle="Daily and monthly attendance, corrections and reports — calculated from tracked time and company policy." />
    <Tabs value={tab} onChange={setTab} tabs={[
      { id: "daily", label: "Daily", icon: "today" }, { id: "monthly", label: "Monthly", icon: "calendar_month" },
      { id: "corrections", label: "Corrections", icon: "rule", badge: pending.data?.pending || undefined }, { id: "reports", label: "Reports", icon: "summarize" }
    ]} />
    {tab === "daily" && <DailyView initialDate={sp.get("date") || ""} />}
    {tab === "monthly" && <MonthlyView />}
    {tab === "corrections" && <Corrections onChange={() => void pending.reload()} />}
    {tab === "reports" && <Reports />}
  </div>;
}

type DSort = "name" | "status" | "checkInAt" | "checkOutAt" | "lateMinutes" | "workedSeconds" | "overtimeSeconds";
function DailyView({ initialDate }: { initialDate: string }) {
  const { can, me } = useAdmin();
  const [date, setDate] = useState(/^\d{4}-\d{2}-\d{2}$/.test(initialDate) ? initialDate : todayLocal());
  const [dep, setDep] = useState("");
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState<{ key: DSort; dir: "asc" | "desc" }>({ key: "name", dir: "asc" });
  const [edit, setEdit] = useState<DailyRow | null>(null);
  const r = useApi<Daily>(`/api/admin/attendance?view=daily&date=${date}${dep ? `&department=${encodeURIComponent(dep)}` : ""}`, { refreshMs: date === todayLocal() ? 60_000 : undefined });
  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    const list = (r.data?.rows || []).filter(x => (!status || (status === "late" ? x.lateMinutes > 0 : status === "early" ? x.earlyMinutes > 0 : status === "overtime" ? x.overtimeSeconds > 0 : status === "present" ? ["present", "in_progress"].includes(x.status) : x.status === status))
      && (!t || `${x.name} ${x.employeeId} ${x.department}`.toLowerCase().includes(t)));
    return sortRows(list, sort.key, sort.dir);
  }, [r.data, q, status, sort]);
  const paged = usePaged(rows, 25);
  if (!r.data) return r.error ? <ErrorBox {...r.error} /> : <PageSkeleton cards={6} />;
  const T = r.data.totals, P = r.data.policy;
  const stat = (key: string) => () => setStatus(s => (s === key ? "" : key));
  return <div className="space-y-6">
    <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
      <button className="text-left" onClick={stat("present")}><StatCard icon="how_to_reg" tone="green" label="Present" value={T.present} sub={`of ${T.employees}`} /></button>
      <button className="text-left" onClick={stat("half_day")}><StatCard icon="contrast" tone="amber" label="Half day" value={T.halfDay} /></button>
      <button className="text-left" onClick={stat("absent")}><StatCard icon="person_off" tone="rose" label="Absent" value={T.absent} /></button>
      <button className="text-left" onClick={stat("leave")}><StatCard icon="beach_access" tone="violet" label="On leave" value={T.leave} /></button>
      <button className="text-left" onClick={stat("late")}><StatCard icon="alarm" tone="amber" label="Late arrivals" value={T.late} sub={`${T.early} early leaves`} /></button>
      <button className="text-left" onClick={stat("overtime")}><StatCard icon="more_time" tone="blue" label="Overtime" value={hrs(T.overtimeSeconds)} sub={`${hrs(T.workedSeconds)} worked in total`} /></button>
    </div>
    <Card bodyClass="p-0" title={`Attendance · ${r.data.date}`} icon="today" actions={<div className="flex flex-wrap items-center gap-2">
      <input type="date" className="input !w-auto !py-2" value={date} max={r.data.today} onChange={e => e.target.value && setDate(e.target.value)} aria-label="Date" />
      <SearchInput value={q} onChange={setQ} placeholder="Search…" /><DepartmentSelect value={dep} onChange={setDep} />
      <select className="input !w-auto !py-2" value={status} onChange={e => setStatus(e.target.value)} aria-label="Status filter">
        <option value="">All</option><option value="present">Present</option><option value="in_progress">In progress</option><option value="half_day">Half day</option><option value="absent">Absent</option><option value="leave">Leave</option><option value="late">Late</option><option value="early">Left early</option><option value="overtime">Overtime</option>
      </select>
      <ExportButtons type="attendance" filters={{ from: date, to: date, department: dep || undefined }} /></div>}>
      {!rows.length ? <Empty icon="event_busy" title="No records match" /> : <TableWrap><table className="table">
        <thead><tr><SortTh k="name" label="Employee" sort={sort} setSort={setSort} /><th>Shift</th><SortTh k="status" label="Status" sort={sort} setSort={setSort} /><SortTh k="checkInAt" label="First login" sort={sort} setSort={setSort} /><SortTh k="checkOutAt" label="Last logout" sort={sort} setSort={setSort} />
          <SortTh k="lateMinutes" label="Late" sort={sort} setSort={setSort} /><th>Early</th><SortTh k="workedSeconds" label="Worked" sort={sort} setSort={setSort} /><th>Active / idle</th><th>Break</th><SortTh k="overtimeSeconds" label="Overtime" sort={sort} setSort={setSort} />{can("attendance.approve") && <th />}</tr></thead>
        <tbody>{paged.items.map(x => <tr key={x.employeeId}>
          <td><Link href={`/admin/employees/${x.uid}`} className="flex items-center gap-2.5 hover:underline"><Avatar name={x.name} size={28} /><span><span className="block font-medium">{x.name}</span><span className="block text-xs text-subtle">{x.department || "—"}</span></span></Link></td>
          <td className="whitespace-nowrap text-xs text-muted">{x.shift}</td>
          <td><span className="inline-flex items-center gap-1"><StatusBadge status={x.status} />{x.edited && <span title="Edited by an admin"><Icon name="edit" size={13} className="text-subtle" /></span>}{x.status === "leave" && x.leaveType && <span className="text-xs capitalize text-subtle">{x.leaveType}</span>}</span></td>
          <td>{fmtT(x.checkInAt)}</td><td>{fmtT(x.checkOutAt)}</td>
          <td>{x.lateMinutes ? <span className="font-medium text-amber-600 dark:text-amber-400">{x.lateMinutes}m</span> : "—"}</td>
          <td>{x.earlyMinutes ? <span className="text-amber-600 dark:text-amber-400">{x.earlyMinutes}m</span> : "—"}</td>
          <td className="font-medium">{fmtDur(x.workedSeconds)}</td><td className="whitespace-nowrap text-xs text-muted">{fmtDur(x.activeSeconds)} / {fmtDur(x.idleSeconds)}</td>
          <td>{fmtDur(x.breakSeconds)}</td><td>{x.overtimeSeconds ? fmtDur(x.overtimeSeconds) : "—"}</td>
          {can("attendance.approve") && <td><button className="btn btn-ghost btn-sm" onClick={() => setEdit(x)} aria-label={`Edit ${x.name}`}><Icon name="edit" size={16} /></button></td>}
        </tr>)}</tbody></table></TableWrap>}
      <Pagination {...paged} label="employees" />
      <p className="border-t border-line px-4 py-3 text-xs text-subtle">Policy: shift {P.shift.start}–{P.shift.end} (late after {P.shift.lateGraceMinutes} min grace) · present ≥ {P.presentMinHours}h{P.halfDayMinHours ? ` · half day ≥ ${P.halfDayMinHours}h` : ""} · overtime after {P.overtimeAfterHours}h. <Link className="text-brand-fg hover:underline" href="/admin/settings?tab=attendance">Change rules</Link></p>
    </Card>
    {edit && <AttendanceEditModal org={me.organizationId} employeeId={edit.employeeId} name={edit.name} day={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void r.reload(); }} />}
  </div>;
}

type Monthly = { month: string; dates: string[]; today: string; rows: { uid: string; employeeId: string; name: string; department: string; statuses: string[]; totals: { present: number; halfDay: number; absent: number; leave: number; late: number; workedSeconds: number; overtimeSeconds: number; attendancePercent: number | null } }[]; holidays: string[] };
function MonthlyView() {
  const [month, setMonth] = useState(todayLocal().slice(0, 7));
  const [dep, setDep] = useState("");
  const [q, setQ] = useState("");
  const r = useApi<Monthly>(`/api/admin/attendance?view=monthly&month=${month}${dep ? `&department=${encodeURIComponent(dep)}` : ""}`);
  const rows = useMemo(() => { const t = q.trim().toLowerCase(); return (r.data?.rows || []).filter(x => !t || `${x.name} ${x.employeeId}`.toLowerCase().includes(t)); }, [r.data, q]);
  const paged = usePaged(rows, 25);
  const [y, m] = month.split("-").map(Number);
  const range = { from: `${month}-01`, to: r.data ? r.data.dates[r.data.dates.length - 1] : `${month}-28` };
  return <Card bodyClass="p-0" title="Monthly attendance" icon="calendar_month" actions={<div className="flex flex-wrap items-center gap-2">
    <input type="month" className="input !w-auto !py-2" value={month} max={todayLocal().slice(0, 7)} onChange={e => e.target.value && setMonth(e.target.value)} aria-label="Month" />
    <SearchInput value={q} onChange={setQ} /><DepartmentSelect value={dep} onChange={setDep} />
    <ExportButtons type="attendance" filters={{ from: range.from, to: range.to < todayLocal() ? range.to : todayLocal(), department: dep || undefined }} /></div>}>
    {r.error ? <div className="p-4"><ErrorBox {...r.error} /></div> : !r.data ? <div className="p-5"><Skeleton className="h-72 w-full" /></div> : !rows.length ? <Empty icon="calendar_month" title="No employees" /> : <>
      <TableWrap><table className="table text-xs">
        <thead><tr><th className="sticky left-0 z-10 bg-surface">Employee</th>{r.data.dates.map(d => { const wd = new Date(`${d}T00:00:00Z`).getUTCDay(); return <th key={d} className={`!px-0.5 text-center ${wd === 0 || wd === 6 ? "text-subtle" : ""}`}>{Number(d.slice(8))}</th>; })}
          <th>P</th><th>½</th><th>A</th><th>L</th><th>Late</th><th>Worked</th><th>%</th></tr></thead>
        <tbody>{paged.items.map(x => <tr key={x.uid}>
          <td className="sticky left-0 z-10 bg-surface"><Link href={`/admin/employees/${x.uid}`} className="whitespace-nowrap font-medium hover:underline">{x.name}</Link></td>
          {x.statuses.map((s, i) => { const c = statusCell(s); return <td key={i} className="!px-0.5 text-center"><span className={`inline-grid h-6 w-6 place-items-center rounded text-[10px] font-semibold ${c.cls}`} title={`${r.data!.dates[i]} · ${s.replace("_", " ")}`}>{c.short}</span></td>; })}
          <td>{x.totals.present}</td><td>{x.totals.halfDay}</td><td>{x.totals.absent}</td><td>{x.totals.leave}</td><td>{x.totals.late}</td><td className="whitespace-nowrap">{hrs(x.totals.workedSeconds)}</td><td>{pctTxt(x.totals.attendancePercent)}</td>
        </tr>)}</tbody></table></TableWrap>
      <Pagination {...paged} label="employees" />
      <div className="flex flex-wrap gap-3 border-t border-line px-4 py-3 text-xs text-muted">{STATUS_LEGEND.map(s => { const c = statusCell(s); return <span key={s} className="inline-flex items-center gap-1.5"><span className={`grid h-4 w-4 place-items-center rounded text-[10px] font-semibold ${c.cls}`}>{c.short}</span>{s.replace("_", " ")}</span>; })}
        <span className="ml-auto">{new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" })} · {r.data.holidays.length} holiday{r.data.holidays.length === 1 ? "" : "s"}</span></div>
    </>}
  </Card>;
}

type Correction = { id: string; employeeId: string; uid: string | null; name: string; department: string; date: string; checkIn: string | null; checkOut: string | null; reason: string; status: string; createdAt: number | null; reviewedAt: number | null; reviewedByName: string | null; reviewNote: string | null };
function Corrections({ onChange }: { onChange: () => void }) {
  const { can } = useAdmin();
  const [status, setStatus] = useState("pending");
  const [act, setAct] = useState<{ c: Correction; decision: "approved" | "rejected" } | null>(null);
  const r = useApi<{ items: Correction[]; pending: number }>(`/api/admin/attendance/corrections${status ? `?status=${status}` : ""}`);
  const paged = usePaged(r.data?.items || [], 20);
  return <Card bodyClass="p-0" title="Correction requests" icon="rule" actions={<select className="input !w-auto !py-2" value={status} onChange={e => setStatus(e.target.value)} aria-label="Status">
    <option value="pending">Pending</option><option value="approved">Approved</option><option value="rejected">Rejected</option><option value="">All</option></select>}>
    {r.error ? <div className="p-4"><ErrorBox {...r.error} /></div> : !r.data ? <div className="p-5"><Skeleton className="h-40 w-full" /></div> : !r.data.items.length ? <Empty icon="task_alt" title={status === "pending" ? "No pending requests" : "No requests"} /> : <>
      <TableWrap><table className="table">
        <thead><tr><th>Employee</th><th>Date</th><th>Requested times</th><th>Reason</th><th>Submitted</th><th>Status</th><th /></tr></thead>
        <tbody>{paged.items.map(c => <tr key={c.id}>
          <td>{c.uid ? <Link href={`/admin/employees/${c.uid}`} className="font-medium hover:underline">{c.name}</Link> : c.name}<p className="text-xs text-subtle">{c.department}</p></td>
          <td className="whitespace-nowrap">{c.date}</td><td className="whitespace-nowrap">{c.checkIn || "—"} → {c.checkOut || "—"}</td>
          <td className="max-w-72"><p className="line-clamp-2 text-muted" title={c.reason}>{c.reason}</p></td>
          <td className="whitespace-nowrap text-xs text-muted">{c.createdAt ? fmtDT(c.createdAt) : "—"}</td>
          <td><StatusBadge status={c.status} />{c.reviewedByName && <p className="mt-0.5 text-[11px] text-subtle" title={c.reviewNote || ""}>by {c.reviewedByName}</p>}</td>
          <td className="whitespace-nowrap">{c.status === "pending" && can("attendance.approve") && <div className="flex gap-1">
            <button className="btn btn-primary btn-sm" onClick={() => setAct({ c, decision: "approved" })}><Icon name="check" size={16} />Approve</button>
            <button className="btn btn-outline btn-sm" onClick={() => setAct({ c, decision: "rejected" })}><Icon name="close" size={16} />Reject</button></div>}</td>
        </tr>)}</tbody></table></TableWrap>
      <Pagination {...paged} label="requests" />
    </>}
    {act && <DecisionModal {...act} onClose={() => setAct(null)} onDone={() => { setAct(null); void r.reload(); onChange(); }} />}
  </Card>;
}

function DecisionModal({ c, decision, onClose, onDone }: { c: Correction; decision: "approved" | "rejected"; onClose: () => void; onDone: () => void }) {
  const [note, setNote] = useState("");
  const [markAs, setMarkAs] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true);
    try { await api.patch(`/api/admin/attendance/corrections/${c.id}`, { status: decision, note, ...(markAs ? { markAs } : {}) }); toast.success(decision === "approved" ? "Correction approved" : "Correction rejected", `${c.name} · ${c.date}`); onDone(); }
    catch (x) { toast.error("Couldn’t save", x instanceof Error ? x.message : undefined); }
    finally { setBusy(false); }
  }
  return <Modal title={`${decision === "approved" ? "Approve" : "Reject"} correction · ${c.name}`} onClose={onClose}>
    <form onSubmit={submit} className="space-y-4">
      <Alert tone="blue">{c.date}: {c.checkIn || "—"} → {c.checkOut || "—"}. “{c.reason}”</Alert>
      {decision === "approved" && <div><label className="label" htmlFor="cm-mark">Also set day status</label>
        <select id="cm-mark" className="input" value={markAs} onChange={e => setMarkAs(e.target.value)}><option value="">Calculate from tracked time</option><option value="present">Present</option><option value="half_day">Half day</option></select></div>}
      <div><label className="label" htmlFor="cm-note">Note to employee {decision === "rejected" && "*"}</label><textarea id="cm-note" className="input min-h-20" maxLength={500} required={decision === "rejected"} value={note} onChange={e => setNote(e.target.value)} /></div>
      <div className="flex justify-end gap-2"><button type="button" className="btn btn-outline" onClick={onClose}>Cancel</button><button disabled={busy} className={`btn ${decision === "approved" ? "btn-primary" : "btn-danger"}`}>{busy ? "Saving…" : decision === "approved" ? "Approve" : "Reject"}</button></div>
    </form>
  </Modal>;
}

type RepRow = { uid: string; employeeId: string; name: string; department: string; present: number; halfDay: number; absent: number; leave: number; late: number; early: number; daysWorked: number; workedSeconds: number; overtimeSeconds: number; attendancePercent: number | null; avgPerDaySeconds: number };
type RSort = "name" | "attendancePercent" | "present" | "absent" | "late" | "workedSeconds" | "overtimeSeconds";
function Reports() {
  const range = useRange("30d");
  const [dep, setDep] = useState("");
  const [emp, setEmp] = useState("");
  const [sort, setSort] = useState<{ key: RSort; dir: "asc" | "desc" }>({ key: "name", dir: "asc" });
  const qs = new URLSearchParams({ ...range.params, ...(dep ? { department: dep } : {}), ...(emp ? { employeeId: emp } : {}) }).toString();
  const r = useApi<{ range: { from: string; to: string; days: number }; rows: RepRow[] }>(`/api/admin/attendance/reports?${qs}`);
  const rows = useMemo(() => sortRows(r.data?.rows || [], sort.key, sort.dir), [r.data, sort]);
  const paged = usePaged(rows, 25);
  return <Card bodyClass="p-0" title="Attendance report" icon="summarize" actions={<div className="flex flex-wrap items-center gap-2">
    <RangeFilter r={range} /><DepartmentSelect value={dep} onChange={setDep} /><EmployeeSelect value={emp} onChange={setEmp} />
    <ExportButtons type="attendance" filters={{ ...range.params, department: dep || undefined, employeeId: emp || undefined }} /></div>}>
    {r.error ? <div className="p-4"><ErrorBox {...r.error} /></div> : !r.data ? <div className="p-5"><Skeleton className="h-60 w-full" /></div> : !rows.length ? <Empty icon="summarize" title="No employees" /> : <>
      <p className="px-4 pt-3 text-xs text-subtle">{r.data.range.from} → {r.data.range.to} · {r.data.range.days} days</p>
      <TableWrap><table className="table">
        <thead><tr><SortTh k="name" label="Employee" sort={sort} setSort={setSort} /><SortTh k="attendancePercent" label="Attendance" sort={sort} setSort={setSort} /><SortTh k="present" label="Present" sort={sort} setSort={setSort} /><th>Half day</th><SortTh k="absent" label="Absent" sort={sort} setSort={setSort} /><th>Leave</th>
          <SortTh k="late" label="Late" sort={sort} setSort={setSort} /><th>Early</th><SortTh k="workedSeconds" label="Worked" sort={sort} setSort={setSort} /><th>Avg / day</th><SortTh k="overtimeSeconds" label="Overtime" sort={sort} setSort={setSort} /></tr></thead>
        <tbody>{paged.items.map(x => <tr key={x.uid}>
          <td><Link href={`/admin/employees/${x.uid}`} className="font-medium hover:underline">{x.name}</Link><p className="text-xs text-subtle">{x.department || "—"}</p></td>
          <td><Pill tone={x.attendancePercent === null ? "slate" : x.attendancePercent >= 90 ? "green" : x.attendancePercent >= 75 ? "amber" : "rose"}>{pctTxt(x.attendancePercent)}</Pill></td>
          <td>{x.present}</td><td>{x.halfDay}</td><td>{x.absent}</td><td>{x.leave}</td><td>{x.late}</td><td>{x.early}</td><td>{hrs(x.workedSeconds)}</td><td>{fmtDur(x.avgPerDaySeconds)}</td><td>{x.overtimeSeconds ? hrs(x.overtimeSeconds) : "—"}</td>
        </tr>)}</tbody></table></TableWrap>
      <Pagination {...paged} label="employees" />
    </>}
  </Card>;
}
