"use client";
import { FormEvent, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { Alert, Card, Empty, ErrorBox, PageHeader, Segmented, StatusBadge } from "@/components/ui/ui";
import { PageSkeleton, confirmDialog, toast } from "@/components/ui/feedback";
import { DEFAULT_SETTINGS, countLeaveDays } from "@/lib/employee/policy";
import { api, useApi } from "@/lib/useApi";
import { fmtDT } from "@/lib/format";
import type { Leave, LeaveBalance, LeaveType } from "@/types/employee";

type Resp = { leaves: Leave[]; balance: LeaveBalance[]; workingDays: number[]; holidays: string[] };
const LEAVE_META: Record<LeaveType, { label: string; icon: string; hint: string }> = {
  casual: { label: "Casual leave", icon: "beach_access", hint: "Personal errands, short planned time off" },
  sick: { label: "Sick leave", icon: "medical_services", hint: "Illness or medical appointments" },
  paid: { label: "Paid leave", icon: "flight_takeoff", hint: "Planned vacation" }
};
const todayLocal = () => new Date().toLocaleDateString("en-CA");

export default function LeavePage() {
  const r = useApi<Resp>("/api/employee/leave");
  const [tab, setTab] = useState<"all" | "pending" | "approved" | "rejected">("all");
  if (!r.data) return r.error ? <ErrorBox {...r.error} /> : <PageSkeleton cards={3} />;
  const list = r.data.leaves.filter(l => tab === "all" || l.status === tab);

  async function cancel(l: Leave) {
    if (!(await confirmDialog({ title: "Cancel this leave request?", body: `${LEAVE_META[l.type].label}, ${l.from}${l.to !== l.from ? ` → ${l.to}` : ""} (${l.days} day${l.days === 1 ? "" : "s"}). The days go back to your balance.`, confirmLabel: "Cancel request", tone: "danger" }))) return;
    try { await api.del(`/api/employee/leave/${l.id}`); toast.success("Leave request cancelled"); void r.reload(); }
    catch (e) { toast.error("Couldn’t cancel", e instanceof Error ? e.message : undefined); }
  }

  return <div className="space-y-6">
    <PageHeader title="Leave Management" subtitle={`Balances are per calendar year (${new Date().getFullYear()}). Weekends and holidays don’t use leave days.`} />
    <div className="grid gap-4 sm:grid-cols-3">{r.data.balance.map(b => <div key={b.type} className="card p-5">
      <div className="flex items-center justify-between"><p className="text-sm text-muted">{LEAVE_META[b.type].label}</p><span className="grid h-9 w-9 place-items-center rounded-lg bg-accent-soft text-accent-fg"><Icon name={LEAVE_META[b.type].icon} size={20} /></span></div>
      <p className="mt-2 text-2xl font-semibold">{b.available} <span className="text-sm font-normal text-muted">of {b.total} days left</span></p>
      <div className="mt-3 flex h-2 overflow-hidden rounded-full bg-surface-2">
        <div className="h-full bg-slate-400 dark:bg-slate-500" style={{ width: `${(b.used / (b.total || 1)) * 100}%` }} title={`${b.used} used`} />
        <div className="h-full bg-amber-400" style={{ width: `${(b.pending / (b.total || 1)) * 100}%` }} title={`${b.pending} pending`} />
      </div>
      <p className="mt-1.5 text-xs text-subtle">{b.used} used · {b.pending} pending approval</p>
    </div>)}</div>

    <div className="grid gap-6 xl:grid-cols-5">
      <ApplyForm data={r.data} onDone={() => void r.reload()} />
      <Card title="My leave requests" icon="history" className="xl:col-span-3" bodyClass="p-0"
        actions={<Segmented value={tab} onChange={setTab} options={[["all", "All"], ["pending", "Pending"], ["approved", "Approved"], ["rejected", "Rejected"]]} />}>
        {list.length ? <ul className="divide-y divide-line">{list.map(l => <li key={l.id} className="flex flex-wrap items-start gap-4 px-5 py-4">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-surface-2 text-accent-fg"><Icon name={LEAVE_META[l.type].icon} size={20} /></span>
          <div className="min-w-0 flex-1">
            <p className="font-medium">{LEAVE_META[l.type].label} · {l.days} day{l.days === 1 ? "" : "s"}{l.halfDay && " (half day)"}</p>
            <p className="text-sm text-muted">{new Date(`${l.from}T00:00:00Z`).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}{l.to !== l.from && ` → ${new Date(`${l.to}T00:00:00Z`).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}`}</p>
            <p className="mt-1 text-sm">{l.reason}</p>
            {l.decisionNote && <p className="mt-1 text-xs text-muted">Note from approver: {l.decisionNote}</p>}
            <p className="mt-1 text-xs text-subtle">Applied {fmtDT(l.createdAt)}{l.decidedAt ? ` · decided ${fmtDT(l.decidedAt)}` : ""}</p>
          </div>
          <div className="flex flex-col items-end gap-2"><StatusBadge status={l.status} />
            {l.status === "pending" && <button onClick={() => void cancel(l)} className="btn btn-ghost btn-sm !text-rose-600 dark:!text-rose-400"><Icon name="close" size={16} />Cancel</button>}</div>
        </li>)}</ul> : <Empty icon="beach_access" title={r.data.leaves.length ? "Nothing in this list" : "No leave requests yet"}>{!r.data.leaves.length && "Use the form to apply for leave."}</Empty>}
      </Card>
    </div>
  </div>;
}

function ApplyForm({ data, onDone }: { data: Resp; onDone: () => void }) {
  const [form, setForm] = useState({ type: "casual" as LeaveType, from: todayLocal(), to: todayLocal(), halfDay: false, reason: "" });
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const settings = { ...DEFAULT_SETTINGS, workingDays: data.workingDays, holidays: data.holidays };
  const days = form.to >= form.from ? countLeaveDays(form.from, form.to, form.halfDay && form.from === form.to, settings) : 0;
  const bal = data.balance.find(b => b.type === form.type)!;
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm(f => ({ ...f, [k]: v }));

  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError("");
    try {
      const r = await api.post("/api/employee/leave", { ...form, halfDay: form.halfDay && form.from === form.to });
      toast.success("Leave request submitted", `${r.days} day(s) — you’ll be notified when it’s approved or rejected.`);
      setForm(f => ({ ...f, reason: "" })); onDone();
    } catch (err) { setError(err instanceof Error ? err.message : "Couldn’t submit the request."); }
    finally { setBusy(false); }
  }

  return <Card title="Apply for leave" icon="edit_calendar" className="xl:col-span-2">
    <form onSubmit={submit} className="space-y-4">
      <div><span className="label">Leave type</span>
        <div className="grid grid-cols-3 gap-2">{(Object.keys(LEAVE_META) as LeaveType[]).map(t => <button type="button" key={t} onClick={() => set("type", t)} aria-pressed={form.type === t}
          className={`rounded-lg border px-2 py-2.5 text-center text-sm transition ${form.type === t ? "border-accent bg-accent-soft font-medium text-accent-fg" : "border-line hover:bg-surface-2"}`}>
          <Icon name={LEAVE_META[t].icon} size={20} className="mb-0.5 block w-full" />{LEAVE_META[t].label.split(" ")[0]}</button>)}</div>
        <p className="mt-1 text-xs text-subtle">{LEAVE_META[form.type].hint} · {bal.available} day(s) available</p></div>
      <div className="grid grid-cols-2 gap-3">
        <div><label className="label" htmlFor="from">From</label><input id="from" type="date" className="input" value={form.from} onChange={e => setForm(f => ({ ...f, from: e.target.value, to: f.to < e.target.value ? e.target.value : f.to }))} required /></div>
        <div><label className="label" htmlFor="to">To</label><input id="to" type="date" className="input" min={form.from} value={form.to} onChange={e => set("to", e.target.value)} required /></div>
      </div>
      <label className={`flex items-center gap-2 text-sm ${form.from !== form.to ? "opacity-50" : ""}`}>
        <input type="checkbox" checked={form.halfDay && form.from === form.to} disabled={form.from !== form.to} onChange={e => set("halfDay", e.target.checked)} className="h-4 w-4 accent-[var(--accent)]" />Half day (single date only)</label>
      <div><label className="label" htmlFor="reason">Reason</label><textarea id="reason" className="input min-h-20" value={form.reason} onChange={e => set("reason", e.target.value)} required minLength={5} maxLength={500} placeholder="Short reason for your manager" /></div>
      <div className={`rounded-lg px-3 py-2 text-sm ${days > bal.available ? "bg-rose-500/10 text-rose-700 dark:text-rose-300" : "bg-surface-2 text-muted"}`}>
        {days ? <>This uses <b className="text-fg">{days} working day{days === 1 ? "" : "s"}</b> of {bal.type} leave{days > bal.available ? ` — only ${bal.available} available.` : "."}</> : "The selected dates are weekends or holidays."}
      </div>
      {error && <Alert tone="rose">{error}</Alert>}
      <button disabled={busy || !days || days > bal.available} className="btn btn-accent w-full"><Icon name="send" size={18} />{busy ? "Submitting…" : "Submit request"}</button>
    </form>
  </Card>;
}
