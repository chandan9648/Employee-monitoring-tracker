import "server-only";
import { REMINDER_MAX_AGE_MS, tombstonedIds } from "@/lib/notifications/retention";
import { FieldValue } from "firebase-admin/firestore";
import { adminAuth, db } from "@/lib/firebase/admin";
import type { UserContext } from "@/lib/monitoring/auth";
import { num, toMember, toMs } from "@/lib/monitoring/members";
import { orgDateParts, summaryId } from "@/lib/monitoring/summary";
import { type DayStatus, LEAVE_TYPES, type LeaveType, type Settings, addDays, classifyDay, isWorkingDay, mergeSettings, monthDays } from "@/lib/employee/policy";

export const dayDocId = summaryId; // attendance/{org_employee_date} shares the summary id format

// ---------- settings ----------
const settingsCache = new Map<string, { at: number; value: Settings }>();
/** Organization policy (shift, leave, breaks) from monitoring_settings/{orgId}, over defaults. Cached 60s. */
export async function getSettings(organizationId: string): Promise<Settings> {
  const hit = settingsCache.get(organizationId);
  if (hit && Date.now() - hit.at < 60_000) return hit.value;
  const [doc, hol] = await Promise.all([
    db.collection("monitoring_settings").doc(organizationId).get(),
    db.collection("holidays").where("organizationId", "==", organizationId).get()
  ]);
  const value = mergeSettings(doc.data());
  // Holidays managed in the admin panel (holidays collection) join any listed in the settings document.
  value.holidays = [...new Set([...value.holidays, ...hol.docs.map(d => d.data().date as string).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d))])].sort();
  settingsCache.set(organizationId, { at: Date.now(), value });
  return value;
}
export const invalidateSettings = (organizationId: string) => { settingsCache.delete(organizationId); shiftCache.delete(organizationId); empShiftCache.clear(); };

// ---------- shifts ----------
export type Shift = { id: string; name: string; start: string; end: string; lateGraceMinutes: number; earlyLeaveGraceMinutes: number };
const shiftCache = new Map<string, { at: number; value: Shift[] }>();
/** The organization's named shifts (shifts collection). Cached 60s. */
export async function getShifts(organizationId: string): Promise<Shift[]> {
  const hit = shiftCache.get(organizationId);
  if (hit && Date.now() - hit.at < 60_000) return hit.value;
  const snap = await db.collection("shifts").where("organizationId", "==", organizationId).get();
  const value = snap.docs.map(d => { const x = d.data(); return { id: d.id, name: x.name, start: x.start, end: x.end, lateGraceMinutes: num(x.lateGraceMinutes), earlyLeaveGraceMinutes: num(x.earlyLeaveGraceMinutes) }; })
    .sort((a, b) => a.start.localeCompare(b.start));
  shiftCache.set(organizationId, { at: Date.now(), value });
  return value;
}
/** Organization settings with a specific shift applied (late / early rules use the shift's times). */
export function withShift(settings: Settings, shift: Shift | null | undefined): Settings {
  if (!shift) return settings;
  return { ...settings, shift: { start: shift.start, end: shift.end, lateGraceMinutes: shift.lateGraceMinutes, earlyLeaveGraceMinutes: shift.earlyLeaveGraceMinutes } };
}
const empShiftCache = new Map<string, { at: number; shiftId: string | null }>();
/** Settings for one employee: the organization policy plus their assigned shift, if any. */
export async function getEmployeeSettings(user: UserContext): Promise<Settings> {
  const settings = await getSettings(user.organizationId);
  let hit = empShiftCache.get(user.uid);
  if (!hit || Date.now() - hit.at > 60_000) {
    hit = { at: Date.now(), shiftId: ((await db.collection("employees").doc(user.uid).get()).data()?.shiftId as string) || null };
    empShiftCache.set(user.uid, hit);
  }
  if (!hit.shiftId) return settings;
  return withShift(settings, (await getShifts(user.organizationId)).find(s => s.id === hit!.shiftId));
}

// ---------- profile ----------
export async function getProfile(user: UserContext) {
  const [authUser, snap] = await Promise.all([adminAuth.getUser(user.uid), db.collection("employees").doc(user.uid).get()]);
  const p = snap.data() || {};
  return {
    ...toMember(authUser, p),
    joiningDate: typeof p.joiningDate === "string" ? p.joiningDate : toMs(p.joiningDate) ? new Date(toMs(p.joiningDate)!).toISOString().slice(0, 10) : (p.createdAt ? new Date(toMs(p.createdAt)!).toISOString().slice(0, 10) : null),
    reportingManager: (p.reportingManager as string) || null,
    photo: (p.photo as string) || null,
    currentSessionId: (p.currentSessionId as string) || null,
    leaveQuota: p.leaveQuota as Partial<Record<LeaveType, number>> | undefined
  };
}

// ---------- notifications ----------
export type NotificationType = "login" | "disconnected" | "idle" | "break" | "attendance" | "leave" | "task" | "deadline" | "report" | "support" | "system";
export type NewNotification = { type: NotificationType; title: string; body: string; link?: string };

const notifCol = () => db.collection("notifications");
export function notificationDoc(user: UserContext, n: NewNotification) {
  return { organizationId: user.organizationId, employeeId: user.employeeId, ...n, link: n.link || null, read: false, createdAt: FieldValue.serverTimestamp() };
}
const keyedRef = (user: UserContext, key: string) => notifCol().doc(`${user.organizationId}_${user.employeeId}_${key}`.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 300));
/** Adds a notification. With `key`, it is created at most once (deterministic id), so repeated checks never duplicate. */
export async function notify(user: UserContext, n: NewNotification, key?: string) {
  if (!key) return notifCol().add(notificationDoc(user, n));
  if ((await tombstonedIds([keyedRef(user, key)])).size) return; // read and deleted earlier: don't raise again
  await keyedRef(user, key).create(notificationDoc(user, n)).catch((e: { code?: number }) => { if (e.code !== 6) throw e; }); // 6 = ALREADY_EXISTS
}
/** Creates each keyed notification that doesn't exist yet: one batched read, writes only for new ones. */
export async function notifyOnce(user: UserContext, items: { key: string; n: NewNotification }[]) {
  if (!items.length) return;
  const refs = items.map(i => keyedRef(user, i.key));
  const [existing, deleted] = await Promise.all([db.getAll(...refs), tombstonedIds(refs)]);
  const batch = db.batch();
  let writes = 0;
  existing.forEach((snap, i) => { if (!snap.exists && !deleted.has(snap.id)) { batch.create(refs[i], notificationDoc(user, items[i].n)); writes++; } });
  if (writes) await batch.commit().catch((e: { code?: number }) => { if (e.code !== 6) throw e; });
}

// ---------- leave ----------
export type LeaveRow = { id: string; type: LeaveType; from: string; to: string; halfDay: boolean; days: number; reason: string; status: "pending" | "approved" | "rejected" | "cancelled"; createdAt: number | null; decidedAt: number | null; decisionNote: string | null };
export async function listLeaves(user: UserContext): Promise<LeaveRow[]> {
  // Two equality filters: served by built-in indexes, no composite index needed.
  const snap = await db.collection("leave_requests").where("organizationId", "==", user.organizationId).where("employeeId", "==", user.employeeId).get();
  return snap.docs.map(d => {
    const x = d.data();
    return { id: d.id, type: x.type, from: x.from, to: x.to, halfDay: !!x.halfDay, days: num(x.days), reason: x.reason || "", status: x.status, createdAt: toMs(x.createdAt), decidedAt: toMs(x.decidedAt), decisionNote: x.decisionNote || null };
  }).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}
/** Per type: annual quota, approved days used this year, days held by pending requests, and what's left to request. */
export function leaveBalance(leaves: LeaveRow[], settings: Settings, quota: Partial<Record<LeaveType, number>> | undefined, year: string) {
  return LEAVE_TYPES.map(type => {
    const total = typeof quota?.[type] === "number" ? quota[type]! : settings.leavePolicy[type];
    const inYear = leaves.filter(l => l.type === type && l.from.startsWith(year));
    const used = inYear.filter(l => l.status === "approved").reduce((a, l) => a + l.days, 0);
    const pending = inYear.filter(l => l.status === "pending").reduce((a, l) => a + l.days, 0);
    return { type, total, used, pending, available: Math.max(0, total - used - pending) };
  });
}
/** date → approved leave on that date. */
export function leaveByDate(leaves: LeaveRow[]) {
  const m = new Map<string, LeaveRow>();
  for (const l of leaves) if (l.status === "approved") for (let d = l.from; d <= l.to; d = addDays(d, 1)) m.set(d, l);
  return m;
}

// ---------- tasks ----------
export type TaskStatus = "pending" | "in_progress" | "completed";
export type TaskRow = { id: string; title: string; description: string; priority: "low" | "medium" | "high" | "urgent"; status: TaskStatus; progress: number; dueDate: string | null; completionNote: string; assignedByName: string; createdAt: number | null; updatedAt: number | null; completedAt: number | null; history: { at: number; status: string; progress: number; note: string }[] };
export async function listTasks(user: UserContext): Promise<TaskRow[]> {
  const snap = await db.collection("employee_tasks").where("organizationId", "==", user.organizationId).where("assigneeEmployeeId", "==", user.employeeId).get();
  return snap.docs.map(d => toTask(d.id, d.data())).sort((a, b) => (a.status === "completed" ? 1 : 0) - (b.status === "completed" ? 1 : 0) || (a.dueDate || "9999").localeCompare(b.dueDate || "9999"));
}
export function toTask(id: string, x: FirebaseFirestore.DocumentData): TaskRow {
  const due = typeof x.dueDate === "string" ? x.dueDate : toMs(x.dueDate) ? orgDateParts(new Date(toMs(x.dueDate)!)).date : null;
  return {
    id, title: x.title || "Untitled task", description: x.description || "", priority: ["low", "medium", "high", "urgent"].includes(x.priority) ? x.priority : "medium",
    status: ["pending", "in_progress", "completed"].includes(x.status) ? x.status : "pending", progress: Math.min(100, Math.max(0, num(x.progress))),
    dueDate: due, completionNote: x.completionNote || "", assignedByName: x.assignedByName || "", createdAt: toMs(x.createdAt), updatedAt: toMs(x.updatedAt), completedAt: toMs(x.completedAt),
    history: Array.isArray(x.history) ? x.history.map((h: Record<string, unknown>) => ({ at: toMs(h.at) || num(h.at), status: String(h.status || ""), progress: num(h.progress), note: String(h.note || "") })) : []
  };
}

// ---------- attendance ----------
/** Attendance for each date: check-in/out, late/early flags, tracked time and the day's status. */
export async function attendanceDays(user: UserContext, dates: string[], settings: Settings, leaves: LeaveRow[]) {
  if (!dates.length) return [];
  const [att, sums] = await Promise.all([
    db.getAll(...dates.map(d => db.collection("attendance").doc(dayDocId(user.organizationId, user.employeeId, d)))),
    db.getAll(...dates.map(d => db.collection("activity_summaries").doc(summaryId(user.organizationId, user.employeeId, d))))
  ]);
  const today = orgDateParts(new Date()).date;
  const leaveOn = leaveByDate(leaves);
  return dates.map((date, i) => {
    const a = att[i].data() || {}, s = sums[i].data() || {};
    const active = num(s.activeSeconds), idle = num(s.idleSeconds);
    const lastActivity = toMs(s.lastActivityAt);
    const checkOut = Math.max(toMs(a.checkOutAt) || 0, lastActivity || 0) || null;
    const leave = leaveOn.get(date) || null;
    return {
      // An HR/admin decision (approved correction or manual edit) overrides the computed status.
      date, status: (a.statusOverride as DayStatus | undefined) || classifyDay({ date, today, workedSeconds: active + idle, leave: leave ? { halfDay: leave.halfDay } : null, settings }),
      workingDay: isWorkingDay(date, settings),
      checkInAt: toMs(a.checkInAt) || toMs(s.firstActivityAt), checkOutAt: checkOut,
      lateMinutes: num(a.lateMinutes), earlyMinutes: date < today || a.loggedOut ? num(a.earlyMinutes) : 0, sessions: num(a.sessions),
      activeSeconds: active, idleSeconds: idle, breakSeconds: num(s.breakSeconds), workedSeconds: active + idle,
      leaveType: leave?.type || null
    };
  });
}
export const monthOf = (date: string) => date.slice(0, 7);
export const datesUpTo = (month: string, today: string) => monthDays(month).filter(d => d <= today);

// ---------- generated notifications ----------
/**
 * Creates reminders derived from current data — task assignments and deadlines, leave decisions,
 * yesterday's missing attendance and the monthly report. Idempotent; safe to call on every dashboard load.
 */
export async function syncNotifications(user: UserContext, settings: Settings, tasks: TaskRow[], leaves: LeaveRow[]) {
  const today = orgDateParts(new Date()).date;
  const items: { key: string; n: NewNotification }[] = [];
  // Older items are skipped: their reminder was raised long ago and may since have been read and deleted.
  const recent = (ms: number | null) => ms === null || Date.now() - ms < REMINDER_MAX_AGE_MS;
  for (const t of tasks) {
    if (t.status === "completed") continue;
    if (recent(t.createdAt)) items.push({ key: `task_${t.id}`, n: { type: "task", title: "New task assigned", body: `${t.title}${t.dueDate ? ` — due ${t.dueDate}` : ""}`, link: "/me/tasks" } });
    if (t.dueDate && t.dueDate >= today && t.dueDate <= addDays(today, 1)) {
      items.push({ key: `deadline_${t.id}_${t.dueDate}`, n: { type: "deadline", title: t.dueDate === today ? "Task due today" : "Task due tomorrow", body: t.title, link: "/me/tasks" } });
    }
  }
  for (const l of leaves) if ((l.status === "approved" || l.status === "rejected") && recent(l.decidedAt)) {
    items.push({ key: `leave_${l.id}_${l.status}`, n: { type: "leave", title: `Leave ${l.status}`, body: `${l.type} leave ${l.from}${l.to !== l.from ? ` → ${l.to}` : ""}${l.decisionNote ? ` · ${l.decisionNote}` : ""}`, link: "/me/leave" } });
  }
  const yesterday = addDays(today, -1);
  const [y] = await attendanceDays(user, [yesterday], settings, leaves);
  if (y?.status === "absent") items.push({ key: `absent_${yesterday}`, n: { type: "attendance", title: "No attendance recorded yesterday", body: `Nothing was recorded for ${yesterday}. If you worked, request a correction.`, link: "/me/attendance" } });

  const prevMonth = monthOf(addDays(`${monthOf(today)}-01`, -1));
  if (!(await keyedRef(user, `report_${prevMonth}`).get()).exists) {
    const days = await attendanceDays(user, monthDays(prevMonth), settings, leaves);
    if (days.some(d => d.workedSeconds > 0)) {
      const worked = days.reduce((a, d) => a + d.workedSeconds, 0);
      const present = days.filter(d => d.status === "present").length, half = days.filter(d => d.status === "half_day").length;
      items.push({ key: `report_${prevMonth}`, n: { type: "report", title: `Your ${prevMonth} report is ready`, body: `${present} present, ${half} half days, ${Math.round(worked / 360) / 10}h worked.`, link: "/me/performance" } });
    }
  }
  await notifyOnce(user, items);
}

export function audit(user: UserContext, action: string, extra: Record<string, unknown> = {}) {
  return db.collection("audit_logs").add({ organizationId: user.organizationId, actorUid: user.uid, employeeId: user.employeeId, action, ...extra, at: FieldValue.serverTimestamp() });
}
