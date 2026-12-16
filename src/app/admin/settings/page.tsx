"use client";
import { FormEvent, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Icon } from "@/components/ui/Icon";
import { Alert, Card, Empty, ErrorBox, Modal, PageHeader, Pill } from "@/components/ui/ui";
import { PageSkeleton, Skeleton, confirmDialog, toast } from "@/components/ui/feedback";
import { TableWrap, Tabs } from "@/components/admin/kit";
import { api, useApi } from "@/lib/useApi";

type Policy = {
  shift: { start: string; end: string; lateGraceMinutes: number; earlyLeaveGraceMinutes: number }; workingDays: number[]; presentMinHours: number; halfDayMinHours: number; expectedDailyHours: number; overtimeAfterHours: number;
  leavePolicy: { casual: number; sick: number; paid: number }; breakLimits: { lunch: number; tea: number; personal: number; dailyTotal: number };
  idleReminderMinutes: number; idleThresholdSeconds: number; activityIntervalSeconds: 5 | 10; sessionTimeoutMinutes: number; excessiveIdleMinutes: number;
  performanceWeights: { attendance: number; focus: number; hours: number; tasks: number }; hrContact: { name: string; email: string; phone: string } | null;
};
type Company = { company: { name: string; legalName: string; email: string; phone: string; website: string; address: string }; locations: { id: string; name: string; address: string }[]; notificationPrefs: Record<string, boolean>; retentionDays: number; transparencyPolicy: string; geofence: Geofence };
type Resp = { policy: Policy; company: Company; alerts: Record<string, string>; canEdit: boolean };
type TabId = "company" | "hours" | "attendance" | "breaks" | "leave" | "monitoring" | "notifications" | "locations" | "privacy";
const TAB_IDS: TabId[] = ["company", "hours", "attendance", "breaks", "leave", "monitoring", "notifications", "locations", "privacy"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export default function SystemSettings() {
  const sp = useSearchParams();
  const router = useRouter();
  const [tab, setTabState] = useState<TabId>(TAB_IDS.find(t => t === sp.get("tab")) || "company");
  const setTab = (t: TabId) => { setTabState(t); router.replace(`/admin/settings?tab=${t}`, { scroll: false }); };
  const r = useApi<Resp>("/api/admin/settings");
  if (!r.data) return r.error ? <ErrorBox {...r.error} /> : <PageSkeleton cards={2} />;
  const props = { data: r.data, onSaved: () => void r.reload() };
  return <div className="space-y-6">
    <PageHeader title="System Settings" subtitle="Company details and the policies used by attendance, breaks, leave, monitoring and alerts." />
    {!r.data.canEdit && <Alert tone="amber">You can view these settings but not change them.</Alert>}
    <Tabs value={tab} onChange={setTab} tabs={[
      { id: "company", label: "Company", icon: "apartment" }, { id: "hours", label: "Hours & shifts", icon: "schedule" }, { id: "attendance", label: "Attendance rules", icon: "event_available" },
      { id: "breaks", label: "Breaks", icon: "coffee" }, { id: "leave", label: "Leave & holidays", icon: "beach_access" }, { id: "monitoring", label: "Monitoring", icon: "monitoring" },
      { id: "notifications", label: "Notifications", icon: "notifications" }, { id: "locations", label: "Locations & GPS", icon: "location_on" }, { id: "privacy", label: "Privacy & data", icon: "privacy_tip" }
    ]} />
    {tab === "company" && <CompanyTab {...props} />}
    {tab === "hours" && <HoursTab {...props} />}
    {tab === "attendance" && <AttendanceTab {...props} />}
    {tab === "breaks" && <BreaksTab {...props} />}
    {tab === "leave" && <LeaveTab {...props} />}
    {tab === "monitoring" && <MonitoringTab {...props} />}
    {tab === "notifications" && <NotificationsTab {...props} />}
    {tab === "locations" && <div className="space-y-6"><GeofenceCard {...props} /><LocationsTab {...props} /></div>}
    {tab === "privacy" && <PrivacyTab {...props} />}
  </div>;
}

type TabProps = { data: Resp; onSaved: () => void };
/** Saves a settings patch with a toast; returns true on success. */
async function save(body: { policy?: Partial<Policy>; company?: Partial<Company> }, what: string) {
  try { await api.patch("/api/admin/settings", body); toast.success("Settings saved", what); return true; }
  catch (e) { toast.error("Couldn’t save", e instanceof Error ? e.message : undefined); return false; }
}
function SaveBar({ busy, disabled }: { busy: boolean; disabled: boolean }) {
  return <div className="flex justify-end border-t border-line pt-4"><button disabled={busy || disabled} className="btn btn-primary"><Icon name="save" size={18} />{busy ? "Saving…" : "Save changes"}</button></div>;
}
function useForm<T>(initial: T, onSubmit: (v: T) => Promise<boolean>, onSaved: () => void) {
  const [v, setV] = useState(initial);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => { e.preventDefault(); setBusy(true); if (await onSubmit(v)) onSaved(); setBusy(false); };
  return { v, setV, busy, submit };
}
const Num = ({ id, label, value, onChange, min = 0, max, step = 1, hint, disabled }: { id: string; label: string; value: number; onChange: (n: number) => void; min?: number; max?: number; step?: number; hint?: string; disabled?: boolean }) =>
  <div><label className="label" htmlFor={id}>{label}</label><input id={id} type="number" className="input" min={min} max={max} step={step} value={Number.isFinite(value) ? value : ""} disabled={disabled} onChange={e => onChange(Number(e.target.value))} required />{hint && <p className="mt-1 text-xs text-subtle">{hint}</p>}</div>;

function CompanyTab({ data, onSaved }: TabProps) {
  const f = useForm(data.company.company, v => save({ company: { company: v } }, "Company information"), onSaved);
  const set = (k: keyof Company["company"]) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => f.setV({ ...f.v, [k]: e.target.value });
  const dis = !data.canEdit;
  return <Card title="Company information" icon="apartment"><form onSubmit={f.submit} className="space-y-4">
    <div className="grid gap-4 sm:grid-cols-2">
      <div><label className="label" htmlFor="c-name">Company name</label><input id="c-name" className="input" maxLength={120} value={f.v.name} onChange={set("name")} disabled={dis} /></div>
      <div><label className="label" htmlFor="c-legal">Legal name</label><input id="c-legal" className="input" maxLength={160} value={f.v.legalName} onChange={set("legalName")} disabled={dis} /></div>
      <div><label className="label" htmlFor="c-email">Contact email</label><input id="c-email" type="email" className="input" maxLength={120} value={f.v.email} onChange={set("email")} disabled={dis} /></div>
      <div><label className="label" htmlFor="c-phone">Phone</label><input id="c-phone" className="input" maxLength={30} value={f.v.phone} onChange={set("phone")} disabled={dis} /></div>
      <div className="sm:col-span-2"><label className="label" htmlFor="c-web">Website</label><input id="c-web" className="input" maxLength={160} value={f.v.website} onChange={set("website")} disabled={dis} /></div>
      <div className="sm:col-span-2"><label className="label" htmlFor="c-addr">Address</label><textarea id="c-addr" className="input min-h-20" maxLength={300} value={f.v.address} onChange={set("address")} disabled={dis} /></div>
    </div>
    <SaveBar busy={f.busy} disabled={dis} />
  </form></Card>;
}

function HoursTab({ data, onSaved }: TabProps) {
  const P = data.policy;
  const f = useForm({ shift: P.shift, workingDays: P.workingDays, expectedDailyHours: P.expectedDailyHours }, v => v.workingDays.length ? save({ policy: v }, "Working hours") : (toast.error("Choose at least one working day"), Promise.resolve(false)), onSaved);
  const dis = !data.canEdit;
  return <div className="grid gap-6 xl:grid-cols-2">
    <Card title="Company working hours" icon="schedule"><form onSubmit={f.submit} className="space-y-4">
      <div className="grid grid-cols-2 gap-4">
        <div><label className="label" htmlFor="h-start">Shift start</label><input id="h-start" type="time" className="input" required value={f.v.shift.start} onChange={e => f.setV({ ...f.v, shift: { ...f.v.shift, start: e.target.value } })} disabled={dis} /></div>
        <div><label className="label" htmlFor="h-end">Shift end</label><input id="h-end" type="time" className="input" required value={f.v.shift.end} onChange={e => f.setV({ ...f.v, shift: { ...f.v.shift, end: e.target.value } })} disabled={dis} /></div>
        <Num id="h-late" label="Late grace (min)" value={f.v.shift.lateGraceMinutes} max={240} onChange={n => f.setV({ ...f.v, shift: { ...f.v.shift, lateGraceMinutes: n } })} disabled={dis} />
        <Num id="h-early" label="Early-leave grace (min)" value={f.v.shift.earlyLeaveGraceMinutes} max={240} onChange={n => f.setV({ ...f.v, shift: { ...f.v.shift, earlyLeaveGraceMinutes: n } })} disabled={dis} />
        <Num id="h-exp" label="Expected hours per day" value={f.v.expectedDailyHours} max={24} step={0.5} onChange={n => f.setV({ ...f.v, expectedDailyHours: n })} disabled={dis} hint="Used for the hours part of the performance score." />
      </div>
      <div><span className="label">Working days</span><div className="flex flex-wrap gap-1.5">{DAYS.map((d, i) => { const on = f.v.workingDays.includes(i); return <button type="button" key={d} disabled={dis} onClick={() => f.setV({ ...f.v, workingDays: on ? f.v.workingDays.filter(x => x !== i) : [...f.v.workingDays, i].sort() })} className={`btn btn-sm ${on ? "btn-primary" : "btn-outline"}`} aria-pressed={on}>{d}</button>; })}</div></div>
      <SaveBar busy={f.busy} disabled={dis} />
    </form></Card>
    <Shifts canEdit={data.canEdit} />
  </div>;
}

type Shift = { id: string; name: string; start: string; end: string; lateGraceMinutes: number; earlyLeaveGraceMinutes: number; employees: number };
function Shifts({ canEdit }: { canEdit: boolean }) {
  const r = useApi<{ items: Shift[] }>("/api/admin/shifts");
  const [edit, setEdit] = useState<Shift | "new" | null>(null);
  async function remove(s: Shift) {
    if (!(await confirmDialog({ title: `Delete shift “${s.name}”?`, body: "Only shifts with no employees can be deleted.", confirmLabel: "Delete", tone: "danger" }))) return;
    try { await api.del(`/api/admin/shifts/${s.id}`); toast.success("Shift deleted"); void r.reload(); } catch (e) { toast.error("Couldn’t delete", e instanceof Error ? e.message : undefined); }
  }
  return <Card title="Shifts" icon="work_history" bodyClass="p-0" actions={canEdit ? <button className="btn btn-outline btn-sm" onClick={() => setEdit("new")}><Icon name="add" size={16} />New shift</button> : undefined}>
    {r.error ? <div className="p-4"><ErrorBox {...r.error} /></div> : !r.data ? <div className="p-5"><Skeleton className="h-32 w-full" /></div> : !r.data.items.length ? <Empty icon="work_history" title="No named shifts">Everyone uses the company hours. Add shifts for night or split teams, then assign them on employee profiles.</Empty> :
      <TableWrap><table className="table"><thead><tr><th>Name</th><th>Hours</th><th>Grace (late / early)</th><th>Employees</th><th /></tr></thead>
        <tbody>{r.data.items.map(s => <tr key={s.id}><td className="font-medium">{s.name}</td><td>{s.start}–{s.end}</td><td>{s.lateGraceMinutes} / {s.earlyLeaveGraceMinutes} min</td><td>{s.employees}</td>
          <td className="whitespace-nowrap">{canEdit && <><button className="btn btn-ghost btn-sm" onClick={() => setEdit(s)} aria-label="Edit shift"><Icon name="edit" size={16} /></button><button className="btn btn-ghost btn-sm text-rose-600 dark:text-rose-400" onClick={() => void remove(s)} aria-label="Delete shift"><Icon name="delete" size={16} /></button></>}</td></tr>)}</tbody></table></TableWrap>}
    {edit && <ShiftModal shift={edit === "new" ? null : edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void r.reload(); }} />}
  </Card>;
}
function ShiftModal({ shift, onClose, onSaved }: { shift: Shift | null; onClose: () => void; onSaved: () => void }) {
  const [v, setV] = useState({ name: shift?.name || "", start: shift?.start || "09:00", end: shift?.end || "18:00", lateGraceMinutes: shift?.lateGraceMinutes ?? 15, earlyLeaveGraceMinutes: shift?.earlyLeaveGraceMinutes ?? 15 });
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true);
    try { if (shift) await api.patch(`/api/admin/shifts/${shift.id}`, v); else await api.post("/api/admin/shifts", v); toast.success(shift ? "Shift updated" : "Shift created", v.name); onSaved(); }
    catch (x) { toast.error("Couldn’t save", x instanceof Error ? x.message : undefined); } finally { setBusy(false); }
  }
  return <Modal title={shift ? "Edit shift" : "New shift"} onClose={onClose}><form onSubmit={submit} className="space-y-4">
    <div><label className="label" htmlFor="s-name">Name</label><input id="s-name" className="input" required minLength={2} maxLength={60} value={v.name} onChange={e => setV({ ...v, name: e.target.value })} placeholder="Night shift" /></div>
    <div className="grid grid-cols-2 gap-3">
      <div><label className="label" htmlFor="s-start">Start</label><input id="s-start" type="time" className="input" required value={v.start} onChange={e => setV({ ...v, start: e.target.value })} /></div>
      <div><label className="label" htmlFor="s-end">End</label><input id="s-end" type="time" className="input" required value={v.end} onChange={e => setV({ ...v, end: e.target.value })} /></div>
      <Num id="s-late" label="Late grace (min)" value={v.lateGraceMinutes} max={240} onChange={n => setV({ ...v, lateGraceMinutes: n })} />
      <Num id="s-early" label="Early-leave grace (min)" value={v.earlyLeaveGraceMinutes} max={240} onChange={n => setV({ ...v, earlyLeaveGraceMinutes: n })} />
    </div>
    <div className="flex justify-end gap-2"><button type="button" className="btn btn-outline" onClick={onClose}>Cancel</button><button disabled={busy} className="btn btn-primary">{busy ? "Saving…" : "Save"}</button></div>
  </form></Modal>;
}

function AttendanceTab({ data, onSaved }: TabProps) {
  const P = data.policy;
  const f = useForm({ presentMinHours: P.presentMinHours, halfDayMinHours: P.halfDayMinHours, overtimeAfterHours: P.overtimeAfterHours }, v => save({ policy: v }, "Attendance rules"), onSaved);
  const dis = !data.canEdit;
  return <Card title="Attendance rules" icon="event_available"><form onSubmit={f.submit} className="space-y-4">
    <div className="grid gap-4 sm:grid-cols-3">
      <Num id="a-present" label="Full day (hours)" value={f.v.presentMinHours} max={24} step={0.5} onChange={n => f.setV({ ...f.v, presentMinHours: n })} disabled={dis} hint="Tracked time needed to count as present." />
      <Num id="a-half" label="Half day minimum (hours)" value={f.v.halfDayMinHours} max={24} step={0.5} onChange={n => f.setV({ ...f.v, halfDayMinHours: n })} disabled={dis} hint="Less than this is absent. 0 = any tracked time is a half day." />
      <Num id="a-ot" label="Overtime after (hours)" value={f.v.overtimeAfterHours} max={24} step={0.5} onChange={n => f.setV({ ...f.v, overtimeAfterHours: n })} disabled={dis} />
    </div>
    <Alert tone="blue">Late arrival and early leave use the shift start/end and grace minutes (Hours & shifts tab). Holidays and non-working days are never absences.</Alert>
    <SaveBar busy={f.busy} disabled={dis} />
  </form></Card>;
}

function BreaksTab({ data, onSaved }: TabProps) {
  const f = useForm(data.policy.breakLimits, v => save({ policy: { breakLimits: v } }, "Break policy"), onSaved);
  const dis = !data.canEdit;
  return <Card title="Break policy" icon="coffee"><form onSubmit={f.submit} className="space-y-4">
    <div className="grid gap-4 sm:grid-cols-4">
      <Num id="b-lunch" label="Lunch (min)" value={f.v.lunch} max={1440} onChange={n => f.setV({ ...f.v, lunch: n })} disabled={dis} />
      <Num id="b-tea" label="Tea (min)" value={f.v.tea} max={1440} onChange={n => f.setV({ ...f.v, tea: n })} disabled={dis} />
      <Num id="b-personal" label="Personal (min)" value={f.v.personal} max={1440} onChange={n => f.setV({ ...f.v, personal: n })} disabled={dis} />
      <Num id="b-total" label="Daily total (min)" value={f.v.dailyTotal} max={1440} onChange={n => f.setV({ ...f.v, dailyTotal: n })} disabled={dis} />
    </div>
    <p className="text-xs text-subtle">Breaks longer than these limits are flagged on Break Management, and admins get a “Break duration exceeded” alert.</p>
    <SaveBar busy={f.busy} disabled={dis} />
  </form></Card>;
}

function LeaveTab({ data, onSaved }: TabProps) {
  const f = useForm({ leavePolicy: data.policy.leavePolicy, hr: data.policy.hrContact || { name: "", email: "", phone: "" } },
    v => save({ policy: { leavePolicy: v.leavePolicy, hrContact: v.hr.name || v.hr.email ? v.hr : null } }, "Leave policy"), onSaved);
  const dis = !data.canEdit;
  return <div className="grid gap-6 xl:grid-cols-2">
    <Card title="Leave policy & HR contact" icon="beach_access"><form onSubmit={f.submit} className="space-y-4">
      <div className="grid grid-cols-3 gap-4">{(["casual", "sick", "paid"] as const).map(k => <Num key={k} id={`l-${k}`} label={`${k[0].toUpperCase()}${k.slice(1)} (days/yr)`} value={f.v.leavePolicy[k]} max={365} step={0.5} onChange={n => f.setV({ ...f.v, leavePolicy: { ...f.v.leavePolicy, [k]: n } })} disabled={dis} />)}</div>
      <p className="text-xs text-subtle">Per-employee overrides can be set from Leave Management → Balances.</p>
      <div className="grid gap-4 border-t border-line pt-4 sm:grid-cols-3">
        <div><label className="label" htmlFor="hr-name">HR contact name</label><input id="hr-name" className="input" maxLength={80} value={f.v.hr.name} onChange={e => f.setV({ ...f.v, hr: { ...f.v.hr, name: e.target.value } })} disabled={dis} /></div>
        <div><label className="label" htmlFor="hr-email">HR email</label><input id="hr-email" type="email" className="input" maxLength={120} value={f.v.hr.email} onChange={e => f.setV({ ...f.v, hr: { ...f.v.hr, email: e.target.value } })} disabled={dis} required={!!f.v.hr.name} /></div>
        <div><label className="label" htmlFor="hr-phone">HR phone</label><input id="hr-phone" className="input" maxLength={30} value={f.v.hr.phone} onChange={e => f.setV({ ...f.v, hr: { ...f.v.hr, phone: e.target.value } })} disabled={dis} /></div>
      </div>
      <SaveBar busy={f.busy} disabled={dis} />
    </form></Card>
    <Holidays canEdit={data.canEdit} onChange={onSaved} />
  </div>;
}

function Holidays({ canEdit, onChange }: { canEdit: boolean; onChange: () => void }) {
  const r = useApi<{ items: { id: string; date: string; name: string; optional: boolean }[] }>("/api/admin/holidays");
  const [v, setV] = useState({ date: "", name: "", optional: false });
  const [busy, setBusy] = useState(false);
  const [year, setYear] = useState(new Date().getFullYear());
  async function add(e: FormEvent) {
    e.preventDefault(); setBusy(true);
    try { await api.post("/api/admin/holidays", v); toast.success("Holiday added", `${v.date} · ${v.name}`); setV({ date: "", name: "", optional: false }); void r.reload(); onChange(); }
    catch (x) { toast.error("Couldn’t add", x instanceof Error ? x.message : undefined); } finally { setBusy(false); }
  }
  async function remove(h: { id: string; name: string; date: string }) {
    if (!(await confirmDialog({ title: `Remove ${h.name}?`, body: `${h.date} becomes a normal day again.`, confirmLabel: "Remove", tone: "danger" }))) return;
    try { await api.del(`/api/admin/holidays/${h.id}`); toast.success("Holiday removed"); void r.reload(); onChange(); } catch (x) { toast.error("Couldn’t remove", x instanceof Error ? x.message : undefined); }
  }
  const list = (r.data?.items || []).filter(h => h.date.startsWith(String(year)));
  return <Card title="Holiday calendar" icon="celebration" bodyClass="p-0" actions={<div className="flex items-center gap-1"><button className="btn btn-ghost btn-sm" onClick={() => setYear(y => y - 1)} aria-label="Previous year"><Icon name="chevron_left" size={16} /></button><span className="text-sm font-medium">{year}</span><button className="btn btn-ghost btn-sm" onClick={() => setYear(y => y + 1)} aria-label="Next year"><Icon name="chevron_right" size={16} /></button></div>}>
    {canEdit && <form onSubmit={add} className="flex flex-wrap items-end gap-2 border-b border-line p-4">
      <div><label className="label" htmlFor="hol-date">Date</label><input id="hol-date" type="date" className="input" required value={v.date} onChange={e => setV({ ...v, date: e.target.value })} /></div>
      <div className="min-w-40 flex-1"><label className="label" htmlFor="hol-name">Name</label><input id="hol-name" className="input" required minLength={2} maxLength={80} value={v.name} onChange={e => setV({ ...v, name: e.target.value })} placeholder="Diwali" /></div>
      <label className="flex items-center gap-1.5 pb-2 text-xs"><input type="checkbox" checked={v.optional} onChange={e => setV({ ...v, optional: e.target.checked })} />Optional</label>
      <button disabled={busy} className="btn btn-primary"><Icon name="add" size={18} />Add</button>
    </form>}
    {r.error ? <div className="p-4"><ErrorBox {...r.error} /></div> : !r.data ? <div className="p-5"><Skeleton className="h-32 w-full" /></div> : !list.length ? <Empty icon="celebration" title={`No holidays in ${year}`} /> :
      <ul className="divide-y divide-line">{list.map(h => <li key={h.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
        <span className="w-28 font-mono text-xs">{h.date}</span><span className="text-xs text-subtle">{new Date(`${h.date}T00:00:00Z`).toLocaleDateString(undefined, { weekday: "short", timeZone: "UTC" })}</span>
        <span className="flex-1 font-medium">{h.name}</span>{h.optional && <Pill>optional</Pill>}
        {canEdit && <button className="btn btn-ghost btn-sm text-rose-600 dark:text-rose-400" onClick={() => void remove(h)} aria-label={`Remove ${h.name}`}><Icon name="delete" size={16} /></button>}</li>)}</ul>}
  </Card>;
}

function MonitoringTab({ data, onSaved }: TabProps) {
  const P = data.policy;
  const f = useForm({ idleThresholdSeconds: P.idleThresholdSeconds, activityIntervalSeconds: P.activityIntervalSeconds, sessionTimeoutMinutes: P.sessionTimeoutMinutes, excessiveIdleMinutes: P.excessiveIdleMinutes, idleReminderMinutes: P.idleReminderMinutes, performanceWeights: P.performanceWeights },
    v => save({ policy: v }, "Monitoring settings"), onSaved);
  const dis = !data.canEdit;
  const W = f.v.performanceWeights, sum = W.attendance + W.focus + W.hours + W.tasks;
  return <Card title="Monitoring" icon="monitoring"><form onSubmit={f.submit} className="space-y-5">
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      <Num id="m-idle" label="Idle after (seconds)" value={f.v.idleThresholdSeconds} min={30} max={1800} onChange={n => f.setV({ ...f.v, idleThresholdSeconds: n })} disabled={dis} hint="No mouse, keyboard or scroll input for this long counts as idle." />
      <div><label className="label" htmlFor="m-int">Tracking interval</label><select id="m-int" className="input" value={f.v.activityIntervalSeconds} disabled={dis} onChange={e => f.setV({ ...f.v, activityIntervalSeconds: Number(e.target.value) as 5 | 10 })}><option value={5}>Every 5 seconds</option><option value={10}>Every 10 seconds</option></select><p className="mt-1 text-xs text-subtle">How often activity is summarised for the timeline.</p></div>
      <Num id="m-timeout" label="Session timeout (min idle)" value={f.v.sessionTimeoutMinutes} max={1440} onChange={n => f.setV({ ...f.v, sessionTimeoutMinutes: n })} disabled={dis} hint="End the session after this long idle. 0 = never." />
      <Num id="m-reminder" label="Idle reminder (min)" value={f.v.idleReminderMinutes} max={1440} onChange={n => f.setV({ ...f.v, idleReminderMinutes: n })} disabled={dis} hint="Gentle reminder shown to the employee." />
      <Num id="m-excess" label="Excessive idle alert (min/day)" value={f.v.excessiveIdleMinutes} max={1440} onChange={n => f.setV({ ...f.v, excessiveIdleMinutes: n })} disabled={dis} hint="Admins are alerted when today’s idle time passes this." />
    </div>
    <div className="border-t border-line pt-4">
      <p className="text-sm font-medium">Performance score weights</p><p className="text-xs text-subtle">Must add up to 100. Clicks and keystrokes are never part of the score.</p>
      <div className="mt-3 grid gap-4 sm:grid-cols-4">{([["attendance", "Attendance"], ["focus", "Active share"], ["hours", "Hours"], ["tasks", "Tasks"]] as const).map(([k, l]) =>
        <Num key={k} id={`w-${k}`} label={`${l} (%)`} value={W[k]} max={100} onChange={n => f.setV({ ...f.v, performanceWeights: { ...W, [k]: n } })} disabled={dis} />)}</div>
      <p className={`mt-2 text-xs font-medium ${sum === 100 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}`}>Total: {sum}%</p>
    </div>
    <SaveBar busy={f.busy} disabled={dis || sum !== 100} />
  </form></Card>;
}

function NotificationsTab({ data, onSaved }: TabProps) {
  const f = useForm(data.company.notificationPrefs, v => save({ company: { notificationPrefs: v } }, "Notification preferences"), onSaved);
  const dis = !data.canEdit;
  return <Card title="Admin alerts" icon="notifications"><form onSubmit={f.submit} className="space-y-4">
    <p className="text-sm text-muted">Choose which events create notifications for the admin team.</p>
    <div className="grid gap-2 sm:grid-cols-2">{Object.entries(data.alerts).map(([k, label]) => <label key={k} className="flex items-center justify-between gap-3 rounded-xl border border-line px-3 py-2.5 text-sm">
      <span>{label}</span><input type="checkbox" className="h-4 w-4" checked={f.v[k] !== false} disabled={dis} onChange={e => f.setV({ ...f.v, [k]: e.target.checked })} /></label>)}</div>
    <SaveBar busy={f.busy} disabled={dis} />
  </form></Card>;
}

type Geofence = { enabled: boolean; latitude: number | null; longitude: number | null; radiusMeters: number; maxAccuracyMeters: number };
/** Office GPS geofence: employees must verify they are within the radius before a work session starts. */
function GeofenceCard({ data, onSaved }: TabProps) {
  const g0 = data.company.geofence;
  const [lat, setLat] = useState(g0.latitude === null ? "" : String(g0.latitude));
  const [lng, setLng] = useState(g0.longitude === null ? "" : String(g0.longitude));
  const [radius, setRadius] = useState(g0.radiusMeters);
  const [accuracy, setAccuracy] = useState(g0.maxAccuracyMeters);
  const [enabled, setEnabled] = useState(g0.enabled);
  const [busy, setBusy] = useState(false);
  const [locating, setLocating] = useState(false);
  const dis = !data.canEdit;
  const la = lat.trim() === "" ? null : Number(lat), lo = lng.trim() === "" ? null : Number(lng);
  const validLat = la !== null && Number.isFinite(la) && la >= -90 && la <= 90, validLng = lo !== null && Number.isFinite(lo) && lo >= -180 && lo <= 180;
  const coordsOk = validLat && validLng;

  function useHere() {
    if (!("geolocation" in navigator)) return toast.error("This browser can’t share location");
    setLocating(true);
    navigator.geolocation.getCurrentPosition(p => {
      setLat(p.coords.latitude.toFixed(6)); setLng(p.coords.longitude.toFixed(6)); setLocating(false);
      toast.success("Position filled in", "Accuracy ±" + Math.round(p.coords.accuracy) + " m. Check it on the map before saving.");
    }, e => { setLocating(false); toast.error("Couldn’t read your location", e.code === e.PERMISSION_DENIED ? "Location permission was blocked." : "Try again or enter the coordinates."); },
    { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 });
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    if ((lat || lng || enabled) && !coordsOk) return void toast.error("Enter a valid latitude (−90 to 90) and longitude (−180 to 180)");
    setBusy(true);
    const geofence: Geofence = { enabled, latitude: coordsOk ? la : null, longitude: coordsOk ? lo : null, radiusMeters: radius, maxAccuracyMeters: accuracy };
    if (await save({ company: { geofence } }, enabled ? "GPS verification is on" : "GPS verification is off")) onSaved();
    setBusy(false);
  }
  // OpenStreetMap embed (no API key), framed around the radius.
  const d = coordsOk ? Math.max(radius * 3, 300) / 111_320 : 0;
  const map = coordsOk ? "https://www.openstreetmap.org/export/embed.html?bbox=" + [lo! - d / Math.cos((la! * Math.PI) / 180), la! - d, lo! + d / Math.cos((la! * Math.PI) / 180), la! + d].map(v => v.toFixed(6)).join("%2C") + "&layer=mapnik&marker=" + la + "%2C" + lo : "";
  return <Card title="Office GPS verification" icon="share_location"><form onSubmit={submit} className="space-y-4">
    <p className="text-sm text-muted">When on, employees confirm they are within the office radius (one browser GPS reading, checked on the server) before their work session and attendance start. Browser GPS is approximate and can’t rule out spoofing.</p>
    <label className="flex items-center justify-between gap-3 rounded-xl border border-line px-3 py-2.5 text-sm"><span><span className="font-medium">Require GPS verification at login</span><span className="block text-xs text-subtle">Off = the existing login behaviour, no location asked.</span></span>
      <input type="checkbox" className="h-5 w-5" checked={enabled} disabled={dis} onChange={e => setEnabled(e.target.checked)} /></label>
    <div className="grid gap-4 sm:grid-cols-2">
      <div><label className="label" htmlFor="g-lat">Office latitude</label><input id="g-lat" className="input" inputMode="decimal" placeholder="28.613900" value={lat} disabled={dis} onChange={e => setLat(e.target.value)} aria-invalid={lat !== "" && !validLat} /></div>
      <div><label className="label" htmlFor="g-lng">Office longitude</label><input id="g-lng" className="input" inputMode="decimal" placeholder="77.209000" value={lng} disabled={dis} onChange={e => setLng(e.target.value)} aria-invalid={lng !== "" && !validLng} /></div>
      <Num id="g-radius" label="Allowed radius (metres)" value={radius} min={10} max={50000} onChange={setRadius} disabled={dis} hint="Default 100 m." />
      <Num id="g-acc" label="Max GPS accuracy (metres)" value={accuracy} min={5} max={5000} onChange={setAccuracy} disabled={dis} hint="Less precise readings are rejected; the employee retries. Default 50 m." />
    </div>
    {!dis && <button type="button" className="btn btn-outline btn-sm" onClick={useHere} disabled={locating}><Icon name={locating ? "progress_activity" : "my_location"} size={16} className={locating ? "animate-spin" : ""} />{locating ? "Reading location…" : "Use my current location"}</button>}
    {coordsOk ? <div className="overflow-hidden rounded-xl border border-line">
      <iframe title="Office location map" src={map} className="h-64 w-full" loading="lazy" referrerPolicy="no-referrer" />
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-3 py-2 text-xs text-muted"><span>{la!.toFixed(6)}, {lo!.toFixed(6)} · radius {radius} m</span>
        <a className="font-medium text-brand-fg hover:underline" href={"https://www.google.com/maps?q=" + la + "," + lo} target="_blank" rel="noopener noreferrer">Open in Google Maps</a></div>
    </div> : <Alert tone="blue">Enter the office coordinates (or use your current location while at the office) to see it on the map.</Alert>}
    <SaveBar busy={busy} disabled={dis} />
  </form></Card>;
}

function LocationsTab({ data, onSaved }: TabProps) {
  const f = useForm(data.company.locations, v => save({ company: { locations: v.filter(l => l.name.trim()) } }, "Office locations"), onSaved);
  const dis = !data.canEdit;
  const set = (i: number, k: "name" | "address", val: string) => f.setV(f.v.map((l, j) => (j === i ? { ...l, [k]: val } : l)));
  return <Card title="Office locations" icon="location_on"><form onSubmit={f.submit} className="space-y-3">
    {!f.v.length && <p className="text-sm text-muted">No locations yet. Add offices to filter employees and reports by location.</p>}
    {f.v.map((l, i) => <div key={l.id} className="flex flex-wrap items-start gap-2">
      <input className="input !w-56" placeholder="Name" required maxLength={80} value={l.name} onChange={e => set(i, "name", e.target.value)} disabled={dis} aria-label="Location name" />
      <input className="input min-w-60 flex-1" placeholder="Address" maxLength={300} value={l.address} onChange={e => set(i, "address", e.target.value)} disabled={dis} aria-label="Location address" />
      {!dis && <button type="button" className="btn btn-ghost btn-sm text-rose-600 dark:text-rose-400" onClick={() => f.setV(f.v.filter((_, j) => j !== i))} aria-label="Remove location"><Icon name="delete" size={16} /></button>}
    </div>)}
    {!dis && <button type="button" className="btn btn-outline btn-sm" onClick={() => f.setV([...f.v, { id: Math.random().toString(36).slice(2, 10), name: "", address: "" }])}><Icon name="add" size={16} />Add location</button>}
    <SaveBar busy={f.busy} disabled={dis} />
  </form></Card>;
}

function PrivacyTab({ data, onSaved }: TabProps) {
  const f = useForm({ retentionDays: data.company.retentionDays, transparencyPolicy: data.company.transparencyPolicy }, v => save({ company: v }, "Privacy & data"), onSaved);
  const dis = !data.canEdit;
  const [purging, setPurging] = useState(false);
  const [last, setLast] = useState<string | null>(null);
  useEffect(() => setLast(null), [data]);
  async function purge() {
    if (!(await confirmDialog({ title: "Delete old activity data now?", body: `Detailed 5–10 second activity samples older than ${data.company.retentionDays} days are deleted permanently. Daily summaries, attendance and audit logs are kept.`, confirmLabel: "Delete old data", tone: "danger" }))) return;
    setPurging(true);
    try { const r = await api.post("/api/admin/settings/retention", {}); setLast(`${r.deleted} records deleted${r.more ? " (more remain — run again)" : ""}.`); toast.success("Old data removed", `${r.deleted} records`); }
    catch (x) { toast.error("Couldn’t purge", x instanceof Error ? x.message : undefined); } finally { setPurging(false); }
  }
  return <div className="grid gap-6 xl:grid-cols-2">
    <Card title="Employee transparency notice" icon="privacy_tip"><form onSubmit={f.submit} className="space-y-4">
      <p className="text-sm text-muted">Shown to employees so they know what is monitored and why.</p>
      <textarea className="input min-h-48" maxLength={5000} value={f.v.transparencyPolicy} onChange={e => f.setV({ ...f.v, transparencyPolicy: e.target.value })} disabled={dis} aria-label="Transparency policy"
        placeholder="We record sign-in/out times, active vs idle time, breaks, the CRM page in use and counts of clicks, key presses and scrolls. We never record what you type, passwords, form contents or screenshots." />
      <Num id="p-ret" label="Keep detailed activity for (days)" value={f.v.retentionDays} min={30} max={3650} onChange={n => f.setV({ ...f.v, retentionDays: n })} disabled={dis} />
      <SaveBar busy={f.busy} disabled={dis} />
    </form></Card>
    <Card title="Data retention" icon="auto_delete">
      <ul className="space-y-2 text-sm text-muted">
        <li className="flex gap-2"><Icon name="check" size={18} className="text-emerald-500" />Typed text, passwords, form contents and screenshots are never collected.</li>
        <li className="flex gap-2"><Icon name="check" size={18} className="text-emerald-500" />Detailed activity samples are kept for {data.company.retentionDays} days.</li>
        <li className="flex gap-2"><Icon name="check" size={18} className="text-emerald-500" />Daily summaries, attendance and audit logs are kept for reporting.</li>
      </ul>
      {data.canEdit && <div className="mt-5 border-t border-line pt-4"><button className="btn btn-outline" disabled={purging} onClick={() => void purge()}><Icon name="delete_sweep" size={18} />{purging ? "Deleting…" : "Delete expired data now"}</button>
        {last && <p className="mt-2 text-xs text-muted">{last}</p>}
        <p className="mt-2 text-xs text-subtle">To run it automatically, schedule a daily POST to /api/admin/settings/retention with the x-cron-secret header (see README).</p></div>}
    </Card>
  </div>;
}
