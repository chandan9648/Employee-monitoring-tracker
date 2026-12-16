"use client";
import { FormEvent, useMemo, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { Alert, Card, Empty, ErrorBox, Field, Modal, PageHeader, Segmented, StatCard, StatusBadge } from "@/components/ui/ui";
import { PageSkeleton, toast } from "@/components/ui/feedback";
import { api, useApi } from "@/lib/useApi";
import { fmtDur, fmtT } from "@/lib/format";
import type { AttendanceDay, Shift } from "@/types/employee";

type Resp = {
  month: string; today: string; shift: Shift; presentMinHours: number; expectedDailyHours: number; days: AttendanceDay[];
  summary: { percent: number | null; present: number; halfDay: number; absent: number; leave: number; late: number; early: number; workedSeconds: number };
  corrections: { id: string; date: string; checkIn: string | null; checkOut: string | null; reason: string; status: string; reviewNote: string | null; createdAt: number | null }[];
};

const CELL: Record<string, string> = {
  present: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 ring-emerald-500/30",
  half_day: "bg-amber-500/15 text-amber-700 dark:text-amber-300 ring-amber-500/30",
  absent: "bg-rose-500/15 text-rose-700 dark:text-rose-300 ring-rose-500/30",
  leave: "bg-violet-500/15 text-violet-700 dark:text-violet-300 ring-violet-500/30",
  holiday: "bg-blue-500/10 text-blue-700 dark:text-blue-300 ring-blue-500/20",
  in_progress: "bg-blue-500/15 text-blue-700 dark:text-blue-300 ring-blue-500/30",
  weekend: "bg-surface-2 text-subtle ring-transparent", upcoming: "text-subtle ring-transparent"
};
const shiftMonth = (m: string, n: number) => { const d = new Date(`${m}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); };
const timeOf = (ms: number | null) => (ms ? new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false }) : "");

export default function AttendancePage() {
  const [month, setMonth] = useState("");
  const [view, setView] = useState<"calendar" | "list">("calendar");
  const [selected, setSelected] = useState<string>("");
  const [correct, setCorrect] = useState<AttendanceDay | null>(null);
  const r = useApi<Resp>(`/api/employee/attendance${month ? `?month=${month}` : ""}`);
  const d = r.data;
  const sel = d?.days.find(x => x.date === (selected || d.today)) || null;
  const lead = useMemo(() => (d ? (new Date(`${d.month}-01T00:00:00Z`).getUTCDay() + 6) % 7 : 0), [d]); // Monday-first grid

  if (!d) return r.error ? <ErrorBox {...r.error} /> : <PageSkeleton />;
  const isCurrent = d.month === d.today.slice(0, 7);
  const monthLabel = new Date(`${d.month}-01T00:00:00Z`).toLocaleString([], { month: "long", year: "numeric", timeZone: "UTC" });
  const past = d.days.filter(x => x.date <= d.today && x.status !== "weekend" && x.status !== "upcoming");

  return <div className="space-y-6">
    <PageHeader title="My Attendance" subtitle={`Attendance is recorded automatically when you sign in. Shift ${d.shift.start}–${d.shift.end}, ${d.shift.lateGraceMinutes} min grace.`}
      actions={<div className="flex items-center gap-1">
        <button className="btn btn-outline !p-2" onClick={() => setMonth(shiftMonth(d.month, -1))} aria-label="Previous month"><Icon name="chevron_left" size={20} /></button>
        <span className="min-w-36 text-center text-sm font-medium">{monthLabel}</span>
        <button className="btn btn-outline !p-2" onClick={() => setMonth(shiftMonth(d.month, 1))} disabled={isCurrent} aria-label="Next month"><Icon name="chevron_right" size={20} /></button>
      </div>} />

    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <StatCard icon="percent" tone="green" label="Attendance" value={d.summary.percent != null ? `${d.summary.percent}%` : "—"} sub="Present + ½ half days ÷ working days" />
      <StatCard icon="event_available" tone="blue" label="Present / half day" value={`${d.summary.present} / ${d.summary.halfDay}`} sub={`${d.summary.absent} absent · ${d.summary.leave} on leave`} />
      <StatCard icon="alarm" tone="amber" label="Late logins" value={d.summary.late} sub={`${d.summary.early} early logouts`} />
      <StatCard icon="work_history" tone="violet" label="Hours worked" value={fmtDur(d.summary.workedSeconds)} sub={`Full day = ${d.presentMinHours}h+ tracked`} />
    </div>

    <div className="grid gap-6 xl:grid-cols-3">
      <Card className="xl:col-span-2" title="Attendance calendar" icon="calendar_month" actions={<Segmented value={view} onChange={setView} options={[["calendar", "Calendar"], ["list", "List"]]} />}>
        {view === "calendar" ? <>
          <div className="grid grid-cols-7 gap-1.5 text-center text-xs font-medium text-subtle">{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(w => <div key={w} className="py-1">{w}</div>)}</div>
          <div className="grid grid-cols-7 gap-1.5">
            {Array.from({ length: lead }, (_, i) => <div key={`x${i}`} />)}
            {d.days.map(day => {
              const on = (selected || d.today) === day.date;
              return <button key={day.date} onClick={() => setSelected(day.date)} aria-pressed={on} aria-label={`${day.date}: ${day.status.replace("_", " ")}`}
                className={`relative flex aspect-square flex-col items-center justify-center rounded-lg text-sm ring-1 transition hover:ring-2 sm:aspect-[4/3] ${CELL[day.status]} ${on ? "!ring-2 !ring-accent" : ""} ${day.date === d.today ? "font-bold" : ""}`}>
                <span>{Number(day.date.slice(8))}</span>
                {day.workedSeconds > 0 && <span className="hidden text-[10px] opacity-80 sm:block">{fmtDur(day.workedSeconds)}</span>}
                {day.lateMinutes > 0 && <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-accent" title="Late" />}
              </button>;
            })}
          </div>
          <div className="mt-4 flex flex-wrap gap-2">{["present", "half_day", "absent", "leave", "holiday", "weekend"].map(s => <StatusBadge key={s} status={s} />)}
            <span className="inline-flex items-center gap-1 text-xs text-muted"><span className="h-1.5 w-1.5 rounded-full bg-accent" />Late login</span></div>
        </> : <div className="-mx-5 -mb-5 overflow-x-auto"><table className="table">
          <thead><tr><th>Date</th><th>Status</th><th>Check-in</th><th>Check-out</th><th>Worked</th><th>Break</th><th>Sessions</th><th /></tr></thead>
          <tbody>{[...past].reverse().map(x => <tr key={x.date}>
            <td className="whitespace-nowrap font-medium">{new Date(`${x.date}T00:00:00Z`).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })}</td>
            <td><StatusBadge status={x.status} /></td>
            <td className="whitespace-nowrap">{fmtT(x.checkInAt)}{x.lateMinutes > 0 && <span className="ml-1 text-xs text-accent-fg">+{x.lateMinutes}m late</span>}</td>
            <td className="whitespace-nowrap">{fmtT(x.checkOutAt)}{x.earlyMinutes > 0 && <span className="ml-1 text-xs text-accent-fg">{x.earlyMinutes}m early</span>}</td>
            <td>{x.workedSeconds ? fmtDur(x.workedSeconds) : "—"}</td><td>{x.breakSeconds ? fmtDur(x.breakSeconds) : "—"}</td><td>{x.sessions || "—"}</td>
            <td className="text-right">{x.date < d.today && <button onClick={() => setCorrect(x)} className="btn btn-ghost btn-sm" title="Request correction"><Icon name="edit_calendar" size={18} /></button>}</td>
          </tr>)}</tbody>
        </table></div>}
      </Card>

      <Card title={sel ? new Date(`${sel.date}T00:00:00Z`).toLocaleDateString([], { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }) : "Day details"} icon="today">
        {sel ? <div className="space-y-5">
          <StatusBadge status={sel.status} />
          <dl className="grid grid-cols-2 gap-4">
            <Field label="First login" value={fmtT(sel.checkInAt)} />
            <Field label="Last logout" value={fmtT(sel.checkOutAt)} />
            <Field label="Late login" value={sel.lateMinutes ? <span className="text-accent-fg">{sel.lateMinutes} min late</span> : sel.checkInAt ? "On time" : "—"} />
            <Field label="Early logout" value={sel.earlyMinutes ? <span className="text-accent-fg">{sel.earlyMinutes} min early</span> : sel.checkOutAt && sel.date < d.today ? "No" : "—"} />
            <Field label="Worked" value={fmtDur(sel.workedSeconds)} />
            <Field label="Login sessions" value={sel.sessions || "—"} />
            <Field label="Active / idle" value={`${fmtDur(sel.activeSeconds)} / ${fmtDur(sel.idleSeconds)}`} />
            <Field label="Breaks" value={fmtDur(sel.breakSeconds)} />
          </dl>
          {sel.leaveType && <Alert tone="blue">Approved {sel.leaveType} leave.</Alert>}
          {sel.date < d.today && sel.status !== "weekend" && <button onClick={() => setCorrect(sel)} className="btn btn-outline w-full"><Icon name="edit_calendar" size={18} />Request a correction</button>}
        </div> : <p className="text-sm text-muted">Pick a day on the calendar.</p>}
      </Card>
    </div>

    <Card title="Correction requests" icon="edit_calendar" bodyClass="p-0">
      {d.corrections.length ? <div className="overflow-x-auto"><table className="table">
        <thead><tr><th>Date</th><th>Requested times</th><th>Reason</th><th>Status</th><th>Review</th></tr></thead>
        <tbody>{d.corrections.map(c => <tr key={c.id}><td className="whitespace-nowrap font-medium">{c.date}</td><td className="whitespace-nowrap">{c.checkIn || "—"} → {c.checkOut || "—"}</td>
          <td className="max-w-xs truncate text-muted" title={c.reason}>{c.reason}</td><td><StatusBadge status={c.status} /></td><td className="text-muted">{c.reviewNote || "—"}</td></tr>)}</tbody>
      </table></div> : <Empty icon="fact_check" title="No correction requests">If a day’s times are wrong, select it and click “Request a correction”.</Empty>}
    </Card>

    {correct && <CorrectionModal day={correct} onClose={() => setCorrect(null)} onDone={() => { setCorrect(null); void r.reload(); }} />}
  </div>;
}

function CorrectionModal({ day, onClose, onDone }: { day: AttendanceDay; onClose: () => void; onDone: () => void }) {
  const [checkIn, setIn] = useState(timeOf(day.checkInAt));
  const [checkOut, setOut] = useState(timeOf(day.checkOutAt));
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError("");
    try {
      await api.post("/api/employee/attendance/correction", { date: day.date, ...(checkIn ? { checkIn } : {}), ...(checkOut ? { checkOut } : {}), reason });
      toast.success("Correction requested", "HR will review it. You’ll get a notification when it’s decided.");
      onDone();
    } catch (err) { setError(err instanceof Error ? err.message : "Couldn’t send the request."); }
    finally { setBusy(false); }
  }
  return <Modal title={`Correct attendance — ${day.date}`} onClose={onClose}>
    <form onSubmit={submit} className="space-y-4">
      <p className="text-sm text-muted">Recorded: {fmtT(day.checkInAt)} → {fmtT(day.checkOutAt)}. Enter the correct times.</p>
      <div className="grid grid-cols-2 gap-3">
        <div><label className="label" htmlFor="ci">Correct check-in</label><input id="ci" type="time" className="input" value={checkIn} onChange={e => setIn(e.target.value)} /></div>
        <div><label className="label" htmlFor="co">Correct check-out</label><input id="co" type="time" className="input" value={checkOut} onChange={e => setOut(e.target.value)} /></div>
      </div>
      <div><label className="label" htmlFor="why">Reason</label><textarea id="why" className="input min-h-24" value={reason} onChange={e => setReason(e.target.value)} required minLength={10} placeholder="e.g. Forgot to sign in after the client visit; worked from 10:00." /></div>
      {error && <Alert tone="rose">{error}</Alert>}
      <div className="flex justify-end gap-2"><button type="button" onClick={onClose} className="btn btn-outline">Cancel</button><button disabled={busy} className="btn btn-accent">{busy ? "Sending…" : "Send request"}</button></div>
    </form>
  </Modal>;
}
