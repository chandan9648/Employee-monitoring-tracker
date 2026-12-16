"use client";
import { FormEvent, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { Alert, Modal, StatusBadge } from "@/components/ui/ui";
import { toast } from "@/components/ui/feedback";
import { api } from "@/lib/useApi";
import { fmtDur } from "@/lib/format";

export type AttDay = {
  date: string; status: string; workingDay: boolean; checkInAt: number | null; checkOutAt: number | null; lateMinutes: number; earlyMinutes: number;
  activeSeconds: number; idleSeconds: number; breakSeconds: number; workedSeconds: number; overtimeSeconds: number; leaveType: string | null; sessions: number; edited: boolean;
};
const hhmm = (ms: number | null) => (ms ? new Date(ms).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false }) : "");

/** Edits one attendance record: times, optional status override and a required reason (audit-logged). */
export function AttendanceEditModal({ org, employeeId, name, day, onClose, onSaved }: { org: string; employeeId: string; name: string; day: AttDay; onClose: () => void; onSaved: () => void }) {
  const [checkIn, setIn] = useState(hhmm(day.checkInAt));
  const [checkOut, setOut] = useState(hhmm(day.checkOutAt));
  const [markAs, setMark] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const id = `${org}_${employeeId}_${day.date}`.replace(/[^a-zA-Z0-9_-]/g, "_");
  async function submit(e: FormEvent) {
    e.preventDefault(); setErr(""); setBusy(true);
    try {
      await api.patch(`/api/admin/attendance/${id}`, { employeeId, date: day.date, checkIn: checkIn || null, checkOut: checkOut || null, ...(markAs ? { markAs: markAs === "auto" ? null : markAs } : {}), note });
      toast.success("Attendance updated", `${name} · ${day.date}`); onSaved();
    } catch (x) { setErr(x instanceof Error ? x.message : "Couldn’t save"); }
    finally { setBusy(false); }
  }
  return <Modal title={`Edit attendance · ${name} · ${day.date}`} onClose={onClose}>
    <form onSubmit={submit} className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-sm text-muted">Currently <StatusBadge status={day.status} /> · worked {fmtDur(day.workedSeconds)}</div>
      <div className="grid grid-cols-2 gap-3">
        <div><label className="label" htmlFor="ae-in">First login</label><input id="ae-in" type="time" className="input" value={checkIn} onChange={e => setIn(e.target.value)} /></div>
        <div><label className="label" htmlFor="ae-out">Last logout</label><input id="ae-out" type="time" className="input" value={checkOut} onChange={e => setOut(e.target.value)} /></div>
      </div>
      <div><label className="label" htmlFor="ae-mark">Day status</label>
        <select id="ae-mark" className="input" value={markAs} onChange={e => setMark(e.target.value)}>
          <option value="">Keep as is</option><option value="auto">Calculate from tracked time</option><option value="present">Mark present</option><option value="half_day">Mark half day</option><option value="absent">Mark absent</option>
        </select></div>
      <div><label className="label" htmlFor="ae-note">Reason *</label><textarea id="ae-note" className="input min-h-20" required minLength={3} maxLength={500} value={note} onChange={e => setNote(e.target.value)} placeholder="e.g. Network outage, verified with team lead" /></div>
      <p className="text-xs text-subtle">Late and early minutes are recalculated with the employee’s shift. The change is saved to the record’s history, the audit log, and the employee is notified.</p>
      {err && <Alert tone="rose">{err}</Alert>}
      <div className="flex justify-end gap-2"><button type="button" className="btn btn-outline" onClick={onClose}>Cancel</button><button disabled={busy} className="btn btn-primary"><Icon name="save" size={18} />{busy ? "Saving…" : "Save"}</button></div>
    </form>
  </Modal>;
}

const CELL: Record<string, string> = {
  present: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300", half_day: "bg-amber-500/15 text-amber-700 dark:text-amber-300", absent: "bg-rose-500/15 text-rose-700 dark:text-rose-300",
  leave: "bg-violet-500/15 text-violet-700 dark:text-violet-300", holiday: "bg-blue-500/15 text-blue-700 dark:text-blue-300", weekend: "bg-surface-2 text-subtle", upcoming: "text-subtle", in_progress: "bg-blue-500/10 text-blue-700 dark:text-blue-300"
};
const SHORT: Record<string, string> = { present: "P", half_day: "½", absent: "A", leave: "L", holiday: "H", weekend: "–", upcoming: "", in_progress: "•" };
export const statusCell = (s: string) => ({ cls: CELL[s] || "", short: SHORT[s] ?? "" });
export const STATUS_LEGEND = ["present", "half_day", "absent", "leave", "holiday", "weekend", "in_progress"];

/** Month calendar of one employee's days (Monday first). Clicking a past day calls onPick. */
export function MonthCalendar({ month, days, onPick }: { month: string; days: AttDay[]; onPick?: (d: AttDay) => void }) {
  const first = new Date(`${month}-01T00:00:00Z`).getUTCDay();
  const pad = (first + 6) % 7;
  return <div>
    <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-medium uppercase text-subtle">{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(d => <div key={d}>{d}</div>)}</div>
    <div className="mt-1.5 grid grid-cols-7 gap-1.5">
      {Array.from({ length: pad }, (_, i) => <div key={`p${i}`} />)}
      {days.map(d => {
        const c = statusCell(d.status);
        const clickable = onPick && d.status !== "upcoming";
        return <button key={d.date} type="button" disabled={!clickable} onClick={() => clickable && onPick!(d)}
          className={`flex min-h-16 flex-col rounded-lg border border-line p-1.5 text-left text-xs transition ${c.cls} ${clickable ? "hover:ring-2 hover:ring-brand" : "cursor-default"}`}
          title={`${d.date} · ${d.status.replace("_", " ")}${d.workedSeconds ? ` · ${fmtDur(d.workedSeconds)}` : ""}${d.lateMinutes ? ` · ${d.lateMinutes} min late` : ""}`}>
          <span className="flex items-center justify-between font-semibold">{Number(d.date.slice(8))}{d.edited && <Icon name="edit" size={12} />}</span>
          {d.workedSeconds > 0 && <span className="mt-auto">{fmtDur(d.workedSeconds)}</span>}
          {d.lateMinutes > 0 && <span className="text-[10px] font-medium">Late {d.lateMinutes}m</span>}
          {d.status === "leave" && <span className="text-[10px] capitalize">{d.leaveType}</span>}
        </button>;
      })}
    </div>
    <div className="mt-3 flex flex-wrap gap-3 text-xs text-muted">{STATUS_LEGEND.map(s => <span key={s} className="inline-flex items-center gap-1.5"><span className={`grid h-4 w-4 place-items-center rounded text-[10px] font-semibold ${CELL[s]}`}>{SHORT[s]}</span>{s.replace("_", " ")}</span>)}</div>
  </div>;
}
