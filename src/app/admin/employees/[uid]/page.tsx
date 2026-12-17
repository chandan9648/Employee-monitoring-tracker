"use client";
import { FormEvent, use, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/ui/Icon";
import { Alert, Avatar, Card, Empty, ErrorBox, Field, Modal, Pill, StatCard, StatusBadge, roleTone } from "@/components/ui/ui";
import { PageSkeleton, Skeleton, confirmDialog, toast } from "@/components/ui/feedback";
import { StackedBars } from "@/components/employee/EmployeeCharts";
import { useAdmin } from "@/components/admin/AdminShell";
import { type AdminEmployee, EmployeeForm, sendResetEmail } from "@/components/admin/EmployeeForm";
import { ActivityPanel, SessionsTable } from "@/components/admin/ActivityPanel";
import { type AttDay, AttendanceEditModal, MonthCalendar } from "@/components/admin/AttendanceTools";
import { Tabs, hrs, pctTxt } from "@/components/admin/kit";
import { api, useApi } from "@/lib/useApi";
import { fmtDT, fmtDur, fmtT } from "@/lib/format";

type Live = { status: string; loginAt: number | null; lastHeartbeatAt: number | null; device: { browser?: string; os?: string } | null; module: string | null; openSessions: number };
type Detail = {
  employee: AdminEmployee & { disabled: boolean; emailVerified: boolean; lastSignInAt: string | null; authCreatedAt: string; shift: { name: string; start: string; end: string } | null; reports: { uid: string; name: string; designation: string }[] };
  live: Live;
  last30: { attendancePercent: number | null; workedSeconds: number; avgPerDaySeconds: number; focusRatio: number | null; late: number; early: number; present: number; halfDay: number; absent: number; leave: number; overtimeSeconds: number; breakSeconds: number; score: number | null; hoursPercent: number | null; tasks: { total: number; completed: number; completionRate: number | null; overdue: number }; daily: { date: string; status: string; workedSeconds: number; activeSeconds: number; idleSeconds: number; breakSeconds: number }[] };
  leave: { balance: { type: string; total: number; used: number; pending: number; available: number }[]; recent: { id: string; type: string; from: string; to: string; days: number; status: string; reason: string }[] };
  policyShift: { start: string; end: string };
};
type TabId = "overview" | "attendance" | "activity" | "sessions" | "leave";

export default function EmployeeDetail({ params }: { params: Promise<{ uid: string }> }) {
  const { uid } = use(params);
  const { can, me, loadPeople } = useAdmin();
  const router = useRouter();
  const [tab, setTab] = useState<TabId>("overview");
  const [modal, setModal] = useState<"edit" | "quota" | null>(null);
  const r = useApi<Detail>(`/api/admin/employees/${uid}`, { refreshMs: 30_000 });
  if (!r.data) return r.error ? <ErrorBox {...r.error} /> : <PageSkeleton cards={4} />;
  const { employee: e, live, last30: m, leave } = r.data;
  const self = e.uid === me.uid;

  async function toggleActive() {
    const deactivate = e.active;
    if (deactivate && !(await confirmDialog({ title: `Deactivate ${e.name}?`, body: "They are signed out everywhere and can’t sign in until reactivated.", confirmLabel: "Deactivate", tone: "danger" }))) return;
    try { await api.patch(`/api/admin/employees/${uid}`, { disabled: deactivate }); toast.success(deactivate ? "Deactivated" : "Reactivated", e.name); void r.reload(); loadPeople(true); }
    catch (x) { toast.error("Couldn’t update", x instanceof Error ? x.message : undefined); }
  }
  async function remove() {
    if (!(await confirmDialog({ title: `Delete ${e.name}’s account?`, body: "The sign-in account is deleted permanently and sessions end. History is kept.", confirmLabel: "Delete account", tone: "danger" }))) return;
    try { await api.del(`/api/admin/employees/${uid}`); toast.success("Account deleted", e.name); loadPeople(true); router.replace("/admin/employees"); }
    catch (x) { toast.error("Couldn’t delete", x instanceof Error ? x.message : undefined); }
  }

  return <div className="space-y-6">
    <div className="flex items-center gap-2 text-sm text-muted"><Link href="/admin/employees" className="hover:text-fg">Employee Management</Link><Icon name="chevron_right" size={16} /><span className="text-fg">{e.name || e.email}</span></div>
    <div className="card flex flex-col gap-5 p-5 lg:flex-row lg:items-center">
      <Avatar name={e.name || e.email} src={e.photo} size={72} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2"><h1 className="text-2xl font-semibold tracking-tight">{e.name || e.email}</h1><Pill tone={roleTone(e.role)}>{e.role.replace("_", " ")}</Pill><StatusBadge status={e.active ? live.status : "inactive"} /></div>
        <p className="mt-1 text-sm text-muted">{[e.designation, e.department].filter(Boolean).join(" · ") || "No department"} · <span className="font-mono">{e.employeeId}</span></p>
        <p className="mt-1 text-xs text-subtle">{live.status !== "offline" && live.loginAt ? `Online since ${fmtT(live.loginAt)} · last heartbeat ${fmtT(live.lastHeartbeatAt)}${live.module ? ` · on /${live.module}` : ""}${live.openSessions > 1 ? ` · ${live.openSessions} devices` : ""}` : `Last sign-in ${e.lastSignInAt ? fmtDT(e.lastSignInAt) : "never"}`}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {can("employees.edit") && <button className="btn btn-primary" onClick={() => setModal("edit")}><Icon name="edit" size={18} />Edit</button>}
        {can("employees.edit") && <button className="btn btn-outline" onClick={() => void sendResetEmail(uid)}><Icon name="lock_reset" size={18} />Password reset</button>}
        {can("employees.deactivate") && !self && <button className="btn btn-outline" onClick={() => void toggleActive()}><Icon name={e.active ? "person_off" : "person_check"} size={18} />{e.active ? "Deactivate" : "Reactivate"}</button>}
        {can("employees.deactivate") && !self && <button className="btn btn-outline text-rose-600 dark:text-rose-400" onClick={() => void remove()}><Icon name="delete" size={18} />Delete</button>}
      </div>
    </div>

    <Tabs value={tab} onChange={setTab} tabs={[
      { id: "overview", label: "Overview", icon: "person" }, { id: "attendance", label: "Attendance", icon: "event_available", hidden: !can("attendance.view") },
      { id: "activity", label: "Activity", icon: "monitoring", hidden: !can("monitoring.view") }, { id: "sessions", label: "Sessions", icon: "history", hidden: !can("monitoring.view") },
      { id: "leave", label: "Leave", icon: "beach_access", hidden: !can("leave.view") && !can("leave.approve") }
    ]} />

    {tab === "overview" && <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon="event_available" tone="green" label="Attendance (30 days)" value={pctTxt(m.attendancePercent)} sub={`${m.present} present · ${m.halfDay} half · ${m.absent} absent`} />
        <StatCard icon="schedule" tone="blue" label="Worked (30 days)" value={hrs(m.workedSeconds)} sub={`Avg ${fmtDur(m.avgPerDaySeconds)} / day · ${pctTxt(m.hoursPercent)} of expected`} />
        <StatCard icon="bolt" tone="violet" label="Active share" value={pctTxt(m.focusRatio)} sub={`${m.late} late · ${m.early} early leaves`} />
        <StatCard icon="insights" tone="amber" label="Performance score" value={m.score ?? "—"} sub={`Tasks ${m.tasks.completed}/${m.tasks.total} done${m.tasks.overdue ? ` · ${m.tasks.overdue} overdue` : ""}`} />
      </div>
      <div className="grid gap-6 xl:grid-cols-3">
        <Card title="Last 30 days" icon="bar_chart" className="xl:col-span-2">
          <StackedBars ariaLabel="Active, idle and break hours per day" labels={m.daily.map(d => d.date.slice(5))} format={v => `${v.toFixed(1)}h`}
            series={[{ label: "Active", data: m.daily.map(d => d.activeSeconds / 3600), slot: 1 }, { label: "Idle", data: m.daily.map(d => d.idleSeconds / 3600), slot: 2 }, { label: "Break", data: m.daily.map(d => d.breakSeconds / 3600), slot: 3 }]} />
        </Card>
        <Card title="Profile" icon="badge">
          <dl className="grid grid-cols-2 gap-4">
            <Field label="Email" value={<span className="break-all">{e.email}</span>} /><Field label="Phone" value={e.phone || "—"} />
            <Field label="Joining date" value={e.joiningDate || "—"} /><Field label="Reporting manager" value={e.reportingManagerUid ? <Link className="text-brand-fg hover:underline" href={`/admin/employees/${e.reportingManagerUid}`}>{e.reportingManager}</Link> : "—"} />
            <Field label="Shift" value={e.shift ? `${e.shift.name} (${e.shift.start}–${e.shift.end})` : `Company hours (${r.data.policyShift.start}–${r.data.policyShift.end})`} /><Field label="Office location" value={e.location || "—"} />
            <Field label="Account created" value={fmtDT(e.authCreatedAt)} /><Field label="Email verified" value={e.emailVerified ? "Yes" : "No"} />
            <Field label="Allowed networks" value={e.allowedIps?.length ? <span className="font-mono text-xs">{e.allowedIps.join(", ")}</span> : "Any network"} /><Field label="Last used IP" value={e.lastIp ? <span className="font-mono text-xs">{e.lastIp}</span> : "—"} />
          </dl>
          {!!e.reports.length && <div className="mt-5 border-t border-line pt-4"><p className="mb-2 text-xs font-medium text-subtle">Direct reports ({e.reports.length})</p>
            <ul className="space-y-1.5">{e.reports.map(x => <li key={x.uid}><Link href={`/admin/employees/${x.uid}`} className="flex items-center gap-2 text-sm hover:underline"><Avatar name={x.name} size={22} />{x.name}<span className="text-xs text-subtle">{x.designation}</span></Link></li>)}</ul></div>}
        </Card>
      </div>
    </div>}

    {tab === "attendance" && <EmployeeAttendance employeeId={e.employeeId} name={e.name || e.email} />}
    {tab === "activity" && <ActivityPanel employeeId={e.employeeId} />}
    {tab === "sessions" && <SessionsTable employeeId={e.employeeId} showName={false} />}
    {tab === "leave" && <div className="grid gap-6 xl:grid-cols-3">
      <Card title={`Leave balance ${new Date().getFullYear()}`} icon="account_balance_wallet" actions={(can("leave.approve") || can("employees.edit")) ? <button className="btn btn-outline btn-sm" onClick={() => setModal("quota")}><Icon name="tune" size={16} />Adjust quota</button> : undefined}>
        <ul className="space-y-4">{leave.balance.map(b => <li key={b.type}>
          <div className="flex justify-between text-sm"><span className="font-medium capitalize">{b.type}</span><span className="text-muted">{b.available} of {b.total} left</span></div>
          <div className="mt-1.5 flex h-2 overflow-hidden rounded-full bg-surface-2"><div className="bg-brand" style={{ width: `${b.total ? (b.used / b.total) * 100 : 0}%` }} /><div className="bg-amber-400" style={{ width: `${b.total ? (b.pending / b.total) * 100 : 0}%` }} /></div>
          <p className="mt-1 text-xs text-subtle">{b.used} used · {b.pending} pending</p>
        </li>)}</ul>
        {e.leaveQuota && <p className="mt-4 text-xs text-subtle">Custom quota for this employee (company policy doesn’t apply).</p>}
      </Card>
      <Card title="Recent requests" icon="history" className="xl:col-span-2" bodyClass="p-0" actions={<Link href={`/admin/leaves?employeeId=${encodeURIComponent(e.employeeId)}`} className="text-xs font-medium text-brand-fg hover:underline">All leave →</Link>}>
        {!leave.recent.length ? <Empty icon="beach_access" title="No leave requests" /> : <div className="overflow-x-auto"><table className="table"><thead><tr><th>Type</th><th>Dates</th><th>Days</th><th>Reason</th><th>Status</th></tr></thead>
          <tbody>{leave.recent.map(l => <tr key={l.id}><td className="capitalize">{l.type}</td><td className="whitespace-nowrap">{l.from}{l.to !== l.from ? ` → ${l.to}` : ""}</td><td>{l.days}</td><td className="max-w-64 truncate text-muted" title={l.reason}>{l.reason}</td><td><StatusBadge status={l.status} /></td></tr>)}</tbody></table></div>}
      </Card>
    </div>}

    {modal === "edit" && <EmployeeForm employee={e} onClose={() => setModal(null)} onSaved={() => { setModal(null); void r.reload(); loadPeople(true); }} />}
    {modal === "quota" && <QuotaModal uid={uid} name={e.name} balance={leave.balance} onClose={() => setModal(null)} onSaved={() => { setModal(null); void r.reload(); }} custom={!!e.leaveQuota} />}
  </div>;
}

function QuotaModal({ uid, name, balance, custom, onClose, onSaved }: { uid: string; name: string; balance: { type: string; total: number }[]; custom: boolean; onClose: () => void; onSaved: () => void }) {
  const [q, setQ] = useState<Record<string, number>>(Object.fromEntries(balance.map(b => [b.type, b.total])));
  const [busy, setBusy] = useState(false);
  async function save(e: FormEvent, reset = false) {
    e.preventDefault(); setBusy(true);
    try { await api.patch(`/api/admin/employees/${uid}`, { leaveQuota: reset ? null : { casual: q.casual, sick: q.sick, paid: q.paid } }); toast.success(reset ? "Back to company policy" : "Leave quota saved", name); onSaved(); }
    catch (x) { toast.error("Couldn’t save", x instanceof Error ? x.message : undefined); }
    finally { setBusy(false); }
  }
  return <Modal title={`Leave quota · ${name}`} onClose={onClose}>
    <form onSubmit={save} className="space-y-4">
      <div className="grid grid-cols-3 gap-3">{balance.map(b => <div key={b.type}><label className="label capitalize" htmlFor={`q-${b.type}`}>{b.type} (days/yr)</label>
        <input id={`q-${b.type}`} type="number" min={0} max={365} step={0.5} className="input" value={q[b.type]} onChange={e => setQ(v => ({ ...v, [b.type]: Number(e.target.value) }))} /></div>)}</div>
      <Alert tone="blue">This overrides the company leave policy for this employee only.</Alert>
      <div className="flex justify-between gap-2">
        {custom ? <button type="button" disabled={busy} className="btn btn-ghost" onClick={e => void save(e as unknown as FormEvent, true)}>Use company policy</button> : <span />}
        <div className="flex gap-2"><button type="button" className="btn btn-outline" onClick={onClose}>Cancel</button><button disabled={busy} className="btn btn-primary">Save</button></div>
      </div>
    </form>
  </Modal>;
}

function EmployeeAttendance({ employeeId, name }: { employeeId: string; name: string }) {
  const { can, me } = useAdmin();
  const [month, setMonth] = useState(new Date().toLocaleDateString("en-CA").slice(0, 7));
  const [edit, setEdit] = useState<AttDay | null>(null);
  const r = useApi<{ rows: { totals: Record<string, number | null>; days: AttDay[] }[] }>(`/api/admin/attendance?view=monthly&month=${month}&employeeId=${encodeURIComponent(employeeId)}`);
  const row = r.data?.rows[0];
  return <div className="space-y-6">
    <Card title="Attendance calendar" icon="calendar_month" actions={<input type="month" className="input !w-auto !py-1.5" value={month} max={new Date().toLocaleDateString("en-CA").slice(0, 7)} onChange={e => e.target.value && setMonth(e.target.value)} aria-label="Month" />}>
      {r.error ? <ErrorBox {...r.error} /> : !row ? <Skeleton className="h-80 w-full" /> : <>
        <div className="mb-4 flex flex-wrap gap-2 text-xs">
          {[["Present", row.totals.present], ["Half day", row.totals.halfDay], ["Absent", row.totals.absent], ["Leave", row.totals.leave], ["Late", row.totals.late], ["Early", row.totals.early]].map(([l, v]) => <Pill key={l as string}>{l}: {v ?? 0}</Pill>)}
          <Pill tone="blue">Worked {hrs(row.totals.workedSeconds || 0)}</Pill><Pill tone="violet">Overtime {hrs(row.totals.overtimeSeconds || 0)}</Pill><Pill tone="green">Attendance {pctTxt(row.totals.attendancePercent)}</Pill>
        </div>
        <MonthCalendar month={month} days={row.days} onPick={can("attendance.approve") ? setEdit : undefined} />
        {can("attendance.approve") && <p className="mt-3 text-xs text-subtle">Click a day to correct its times or status.</p>}
      </>}
    </Card>
    {row && <Card title="Daily detail" icon="table_rows" bodyClass="p-0"><div className="overflow-x-auto"><table className="table">
      <thead><tr><th>Date</th><th>Status</th><th>First login</th><th>Last logout</th><th>Late</th><th>Early</th><th>Worked</th><th>Overtime</th><th>Break</th>{can("attendance.approve") && <th />}</tr></thead>
      <tbody>{row.days.filter(d => d.status !== "upcoming").reverse().map(d => <tr key={d.date}>
        <td className="whitespace-nowrap">{d.date}{d.edited && <Icon name="edit" size={13} className="ml-1 text-subtle" />}</td><td><StatusBadge status={d.status} /></td><td>{fmtT(d.checkInAt)}</td><td>{fmtT(d.checkOutAt)}</td>
        <td>{d.lateMinutes ? `${d.lateMinutes} min` : "—"}</td><td>{d.earlyMinutes ? `${d.earlyMinutes} min` : "—"}</td><td>{fmtDur(d.workedSeconds)}</td><td>{d.overtimeSeconds ? fmtDur(d.overtimeSeconds) : "—"}</td><td>{fmtDur(d.breakSeconds)}</td>
        {can("attendance.approve") && <td><button className="btn btn-ghost btn-sm" onClick={() => setEdit(d)} aria-label={`Edit ${d.date}`}><Icon name="edit" size={16} /></button></td>}
      </tr>)}</tbody></table></div></Card>}
    {edit && <AttendanceEditModal org={me.organizationId} employeeId={employeeId} name={name} day={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void r.reload(); }} />}
  </div>;
}
