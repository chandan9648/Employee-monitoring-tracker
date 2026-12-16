"use client";
import { FormEvent, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Icon } from "@/components/ui/Icon";
import { Alert, Card, Empty, ErrorBox, Modal, PageHeader, Pill, StatCard, StatusBadge } from "@/components/ui/ui";
import { PageSkeleton, toast } from "@/components/ui/feedback";
import { useAdmin } from "@/components/admin/AdminShell";
import { DepartmentSelect, EmployeeSelect, ExportButtons, Pagination, SearchInput, TableWrap, Tabs, todayLocal, usePaged } from "@/components/admin/kit";
import { api, useApi } from "@/lib/useApi";
import { fmtDT } from "@/lib/format";

const TYPES = ["casual", "sick", "paid"] as const;
type LeaveItem = { id: string; employeeId: string; uid: string | null; name: string; department: string; type: string; from: string; to: string; halfDay: boolean; days: number; reason: string; status: string; createdAt: number | null; decidedAt: number | null; decisionNote: string | null };
type Bal = { type: string; total: number; used: number; pending: number; available: number };
type Resp = {
  items: LeaveItem[]; counts: { pending: number; approved: number; rejected: number }; year: string; policy: Record<string, number>; holidays: string[];
  balances: { uid: string; employeeId: string; name: string; department: string; custom: boolean; balance: Bal[] }[];
  departments: ({ department: string; requests: number } & Record<string, number | string>)[];
};
type TabId = "applications" | "calendar" | "balances" | "departments";

export default function LeaveManagement() {
  const sp = useSearchParams();
  const { can } = useAdmin();
  const [tab, setTab] = useState<TabId>("applications");
  const [status, setStatus] = useState(sp.get("status") ?? "pending");
  const [type, setType] = useState("");
  const [emp, setEmp] = useState(sp.get("employeeId") || "");
  const [dep, setDep] = useState("");
  const [month, setMonth] = useState(todayLocal().slice(0, 7));
  const [act, setAct] = useState<{ l: LeaveItem; decision: "approved" | "rejected" } | null>(null);
  const qs = new URLSearchParams({ ...(tab === "applications" && status && { status }), ...(type && { type }), ...(emp && { employeeId: emp }), ...(dep && { department: dep }), ...(tab === "calendar" && { month }) });
  const r = useApi<Resp>(`/api/admin/leaves?${qs}`);
  const paged = usePaged(r.data?.items || [], 20);
  if (!r.data) return r.error ? <ErrorBox {...r.error} /> : <PageSkeleton cards={3} />;
  const c = r.data.counts;
  return <div className="space-y-6">
    <PageHeader title="Leave Management" subtitle={`Applications, balances and the leave calendar for ${r.data.year}.`}
      actions={can("settings.manage") ? <Link href="/admin/settings?tab=leave" className="btn btn-outline"><Icon name="tune" size={18} />Leave policy & holidays</Link> : undefined} />
    <div className="grid gap-4 sm:grid-cols-3">
      <button className="text-left" onClick={() => { setTab("applications"); setStatus("pending"); }}><StatCard icon="pending_actions" tone="amber" label="Pending" value={c.pending} sub="waiting for a decision" /></button>
      <button className="text-left" onClick={() => { setTab("applications"); setStatus("approved"); }}><StatCard icon="check_circle" tone="green" label="Approved" value={c.approved} /></button>
      <button className="text-left" onClick={() => { setTab("applications"); setStatus("rejected"); }}><StatCard icon="cancel" tone="rose" label="Rejected" value={c.rejected} /></button>
    </div>
    <Tabs value={tab} onChange={setTab} tabs={[{ id: "applications", label: "Applications", icon: "inbox", badge: c.pending || undefined }, { id: "calendar", label: "Calendar", icon: "calendar_month" }, { id: "balances", label: "Balances", icon: "account_balance_wallet" }, { id: "departments", label: "By department", icon: "corporate_fare" }]} />

    {tab !== "balances" && tab !== "departments" && <div className="flex flex-wrap items-center gap-2">
      {tab === "applications" && <select className="input !w-auto !py-2" value={status} onChange={e => setStatus(e.target.value)} aria-label="Status"><option value="pending">Pending</option><option value="approved">Approved</option><option value="rejected">Rejected</option><option value="cancelled">Cancelled</option><option value="">All</option></select>}
      {tab === "calendar" && <input type="month" className="input !w-auto !py-2" value={month} onChange={e => e.target.value && setMonth(e.target.value)} aria-label="Month" />}
      <select className="input !w-auto !py-2" value={type} onChange={e => setType(e.target.value)} aria-label="Leave type"><option value="">All types</option>{TYPES.map(t => <option key={t} value={t} className="capitalize">{t}</option>)}</select>
      <EmployeeSelect value={emp} onChange={setEmp} /><DepartmentSelect value={dep} onChange={setDep} />
      <div className="ml-auto"><ExportButtons type="leave" filters={{ preset: "90d", department: dep || undefined, employeeId: emp || undefined }} /></div>
    </div>}

    {tab === "applications" && <Card bodyClass="p-0">
      {!r.data.items.length ? <Empty icon="beach_access" title={status === "pending" ? "No pending applications" : "No applications"} /> : <>
        <TableWrap><table className="table">
          <thead><tr><th>Employee</th><th>Type</th><th>Dates</th><th>Days</th><th>Reason</th><th>Applied</th><th>Status</th><th /></tr></thead>
          <tbody>{paged.items.map(l => <tr key={l.id}>
            <td>{l.uid ? <Link href={`/admin/employees/${l.uid}`} className="font-medium hover:underline">{l.name}</Link> : l.name}<p className="text-xs text-subtle">{l.department || "—"}</p></td>
            <td className="capitalize">{l.type}{l.halfDay && <span className="block text-[11px] text-subtle">half day</span>}</td>
            <td className="whitespace-nowrap">{l.from}{l.to !== l.from && <> → {l.to}</>}</td><td>{l.days}</td>
            <td className="max-w-72"><p className="line-clamp-2 text-muted" title={l.reason}>{l.reason}</p></td>
            <td className="whitespace-nowrap text-xs text-muted">{l.createdAt ? fmtDT(l.createdAt) : "—"}</td>
            <td><StatusBadge status={l.status} />{l.decisionNote && <p className="mt-0.5 max-w-40 truncate text-[11px] text-subtle" title={l.decisionNote}>{l.decisionNote}</p>}</td>
            <td className="whitespace-nowrap">{l.status === "pending" && can("leave.approve") && <div className="flex gap-1">
              <button className="btn btn-primary btn-sm" onClick={() => setAct({ l, decision: "approved" })}><Icon name="check" size={16} />Approve</button>
              <button className="btn btn-outline btn-sm" onClick={() => setAct({ l, decision: "rejected" })}><Icon name="close" size={16} />Reject</button></div>}</td>
          </tr>)}</tbody></table></TableWrap>
        <Pagination {...paged} label="applications" /></>}
    </Card>}

    {tab === "calendar" && <LeaveCalendar month={month} items={r.data.items.filter(l => l.status === "approved" || l.status === "pending")} holidays={r.data.holidays} />}
    {tab === "balances" && <Balances data={r.data} onSaved={() => void r.reload()} />}
    {tab === "departments" && <Card bodyClass="p-0" title={`Approved leave days by department · ${r.data.year}`} icon="corporate_fare">
      {!r.data.departments.length ? <Empty icon="corporate_fare" title="No approved leave this year" /> : <TableWrap><table className="table">
        <thead><tr><th>Department</th><th>Requests</th>{TYPES.map(t => <th key={t} className="capitalize">{t}</th>)}<th>Total days</th></tr></thead>
        <tbody>{r.data.departments.map(d => <tr key={d.department}><td className="font-medium">{d.department}</td><td>{d.requests}</td>{TYPES.map(t => <td key={t}>{Number(d[t] || 0)}</td>)}<td className="font-medium">{TYPES.reduce((a, t) => a + Number(d[t] || 0), 0)}</td></tr>)}</tbody>
      </table></TableWrap>}
    </Card>}

    {act && <Decision {...act} onClose={() => setAct(null)} onDone={() => { setAct(null); void r.reload(); }} />}
  </div>;
}

function Decision({ l, decision, onClose, onDone }: { l: LeaveItem; decision: "approved" | "rejected"; onClose: () => void; onDone: () => void }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  async function submit(e: FormEvent) {
    e.preventDefault(); setErr(""); setBusy(true);
    try { await api.patch(`/api/admin/leaves/${l.id}`, { status: decision, note }); toast.success(decision === "approved" ? "Leave approved" : "Leave rejected", `${l.name} was notified`); onDone(); }
    catch (x) { setErr(x instanceof Error ? x.message : "Couldn’t save"); }
    finally { setBusy(false); }
  }
  return <Modal title={`${decision === "approved" ? "Approve" : "Reject"} leave · ${l.name}`} onClose={onClose}>
    <form onSubmit={submit} className="space-y-4">
      <Alert tone="blue"><span className="capitalize">{l.type}</span> leave, {l.from}{l.to !== l.from ? ` → ${l.to}` : ""} ({l.days} day{l.days === 1 ? "" : "s"}). “{l.reason}”</Alert>
      <div><label className="label" htmlFor="ld-note">Note to employee {decision === "rejected" && "*"}</label><textarea id="ld-note" className="input min-h-20" maxLength={500} required={decision === "rejected"} value={note} onChange={e => setNote(e.target.value)} /></div>
      {decision === "approved" && <p className="text-xs text-subtle">The balance is checked again when you approve; it fails if the employee no longer has enough days.</p>}
      {err && <Alert tone="rose">{err}</Alert>}
      <div className="flex justify-end gap-2"><button type="button" className="btn btn-outline" onClick={onClose}>Cancel</button><button disabled={busy} className={`btn ${decision === "approved" ? "btn-primary" : "btn-danger"}`}>{busy ? "Saving…" : decision === "approved" ? "Approve" : "Reject"}</button></div>
    </form>
  </Modal>;
}

function LeaveCalendar({ month, items, holidays }: { month: string; items: LeaveItem[]; holidays: string[] }) {
  const [y, m] = month.split("-").map(Number);
  const n = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const pad = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const days = Array.from({ length: n }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`);
  return <Card title="Leave calendar" icon="calendar_month">
    <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-medium uppercase text-subtle">{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(d => <div key={d}>{d}</div>)}</div>
    <div className="mt-1.5 grid grid-cols-7 gap-1.5">
      {Array.from({ length: pad }, (_, i) => <div key={`p${i}`} />)}
      {days.map(d => {
        const on = items.filter(l => l.from <= d && l.to >= d), hol = holidays.includes(d);
        return <div key={d} className={`min-h-24 rounded-lg border border-line p-1.5 text-xs ${hol ? "bg-blue-500/10" : ""}`}>
          <p className="flex justify-between font-semibold">{Number(d.slice(8))}{hol && <span className="text-[10px] font-medium text-blue-600 dark:text-blue-300">Holiday</span>}</p>
          <ul className="mt-1 space-y-0.5">{on.slice(0, 3).map(l => <li key={l.id} className={`truncate rounded px-1 ${l.status === "pending" ? "bg-amber-500/15 text-amber-700 dark:text-amber-300" : "bg-violet-500/15 text-violet-700 dark:text-violet-300"}`} title={`${l.name} · ${l.type} · ${l.status}`}>{l.name}</li>)}
            {on.length > 3 && <li className="text-[10px] text-subtle">+{on.length - 3} more</li>}</ul>
        </div>;
      })}
    </div>
    <div className="mt-3 flex gap-4 text-xs text-muted"><span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-violet-500/30" />Approved</span><span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-amber-500/30" />Pending</span><span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-blue-500/20" />Holiday</span></div>
  </Card>;
}

function Balances({ data, onSaved }: { data: Resp; onSaved: () => void }) {
  const { can } = useAdmin();
  const [q, setQ] = useState("");
  const [edit, setEdit] = useState<Resp["balances"][number] | null>(null);
  const rows = useMemo(() => data.balances.filter(b => !q || `${b.name} ${b.employeeId} ${b.department}`.toLowerCase().includes(q.toLowerCase())).sort((a, b) => a.name.localeCompare(b.name)), [data, q]);
  const paged = usePaged(rows, 25);
  return <Card bodyClass="p-0" title={`Balances · ${data.year}`} icon="account_balance_wallet" actions={<SearchInput value={q} onChange={setQ} />}>
    <p className="px-4 pt-3 text-xs text-subtle">Company policy: {TYPES.map(t => `${t} ${data.policy[t] ?? 0}`).join(" · ")} days a year. Shown as available / total (used, pending).</p>
    {!rows.length ? <Empty icon="group" title="No employees" /> : <><TableWrap><table className="table">
      <thead><tr><th>Employee</th>{TYPES.map(t => <th key={t} className="capitalize">{t}</th>)}<th /></tr></thead>
      <tbody>{paged.items.map(b => <tr key={b.uid}>
        <td><Link href={`/admin/employees/${b.uid}`} className="font-medium hover:underline">{b.name}</Link>{b.custom && <Pill tone="violet">custom quota</Pill>}<p className="text-xs text-subtle">{b.department || "—"}</p></td>
        {TYPES.map(t => { const x = b.balance.find(v => v.type === t); return <td key={t}>{x ? <><span className={`font-medium ${x.available <= 0 ? "text-rose-600 dark:text-rose-400" : ""}`}>{x.available}</span> / {x.total}<p className="text-[11px] text-subtle">{x.used} used · {x.pending} pending</p></> : "—"}</td>; })}
        <td>{(can("leave.approve") || can("employees.edit")) && <button className="btn btn-ghost btn-sm" onClick={() => setEdit(b)} aria-label={`Adjust quota for ${b.name}`}><Icon name="tune" size={16} /></button>}</td>
      </tr>)}</tbody></table></TableWrap><Pagination {...paged} label="employees" /></>}
    {edit && <QuotaModal row={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); onSaved(); }} />}
  </Card>;
}

function QuotaModal({ row, onClose, onSaved }: { row: Resp["balances"][number]; onClose: () => void; onSaved: () => void }) {
  const [q, setQ] = useState<Record<string, number>>(Object.fromEntries(row.balance.map(b => [b.type, b.total])));
  const [busy, setBusy] = useState(false);
  async function save(reset: boolean) {
    setBusy(true);
    try { await api.patch(`/api/admin/employees/${row.uid}`, { leaveQuota: reset ? null : { casual: q.casual, sick: q.sick, paid: q.paid } }); toast.success(reset ? "Back to company policy" : "Quota saved", row.name); onSaved(); }
    catch (x) { toast.error("Couldn’t save", x instanceof Error ? x.message : undefined); }
    finally { setBusy(false); }
  }
  return <Modal title={`Leave quota · ${row.name}`} onClose={onClose}>
    <form onSubmit={e => { e.preventDefault(); void save(false); }} className="space-y-4">
      <div className="grid grid-cols-3 gap-3">{TYPES.map(t => <div key={t}><label className="label capitalize" htmlFor={`lq-${t}`}>{t}</label><input id={`lq-${t}`} type="number" min={0} max={365} step={0.5} className="input" value={q[t] ?? 0} onChange={e => setQ(v => ({ ...v, [t]: Number(e.target.value) }))} /></div>)}</div>
      <Alert tone="blue">Overrides the company leave policy for this employee only.</Alert>
      <div className="flex justify-between gap-2">{row.custom ? <button type="button" disabled={busy} className="btn btn-ghost" onClick={() => void save(true)}>Use company policy</button> : <span />}
        <div className="flex gap-2"><button type="button" className="btn btn-outline" onClick={onClose}>Cancel</button><button disabled={busy} className="btn btn-primary">Save</button></div></div>
    </form>
  </Modal>;
}
