import "server-only";
import { db } from "@/lib/firebase/admin";
import { num, toMs } from "@/lib/monitoring/members";
import { OPEN_STATUSES } from "@/lib/monitoring/sessions";
import { orgDateParts } from "@/lib/monitoring/summary";
import { STALE_MS } from "@/lib/format";
import { type Settings, addDays, attendancePercent, classifyDay, focusRatio, isWorkingDay, overtimeSeconds } from "@/lib/employee/policy";
import { type LeaveRow, type TaskRow, toTask } from "@/lib/employee/server";
import type { DirEmployee } from "@/lib/admin/server";

export const today = () => orgDateParts(new Date()).date;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** ?preset=today|yesterday|7d|30d|90d or ?from=&to= → inclusive range (max `maxDays`). */
export function rangeFrom(params: URLSearchParams, maxDays = 92) {
  const t = today();
  let from = DATE_RE.test(params.get("from") || "") ? params.get("from")! : t;
  let to = DATE_RE.test(params.get("to") || "") ? params.get("to")! : from;
  const preset = params.get("preset");
  if (preset === "today") from = to = t;
  else if (preset === "yesterday") from = to = addDays(t, -1);
  else if (preset === "7d") { from = addDays(t, -6); to = t; }
  else if (preset === "30d") { from = addDays(t, -29); to = t; }
  else if (preset === "90d") { from = addDays(t, -89); to = t; }
  if (to < from) [from, to] = [to, from];
  if (to > t) to = t > from ? t : to;
  const dates: string[] = [];
  for (let d = from; d <= to && dates.length < maxDays; d = addDays(d, 1)) dates.push(d);
  return { from, to: dates[dates.length - 1] || from, dates };
}

type Doc = FirebaseFirestore.DocumentData;
/** employeeId → date → document. */
export type ByEmpDate = Map<string, Map<string, Doc>>;

function group(snap: FirebaseFirestore.QuerySnapshot) {
  const m: ByEmpDate = new Map();
  for (const d of snap.docs) {
    const x = d.data();
    if (!m.has(x.employeeId)) m.set(x.employeeId, new Map());
    m.get(x.employeeId)!.set(x.date, x);
  }
  return m;
}

const SUMMARY_FIELDS = ["employeeId", "date", "activeSeconds", "idleSeconds", "breakSeconds", "hiddenSeconds", "leftClicks", "rightClicks", "doubleClicks",
  "keyboardInteractions", "scrollEvents", "breaks", "breakByType", "firstActivityAt", "lastActivityAt", "modules"];

/**
 * Daily summaries of the whole organization for a date range in ONE query (index: organizationId + date).
 * Only days with activity exist, so the cost is proportional to real activity, not employees × days.
 */
export async function summariesInRange(org: string, from: string, to: string, opts: { fields?: string[]; employeeId?: string } = {}) {
  let q: FirebaseFirestore.Query = db.collection("activity_summaries").where("organizationId", "==", org);
  if (opts.employeeId) q = q.where("employeeId", "==", opts.employeeId); // index: organizationId + employeeId + date
  return group(await q.where("date", ">=", from).where("date", "<=", to).select(...SUMMARY_FIELDS, ...(opts.fields || [])).get());
}
export async function attendanceInRange(org: string, from: string, to: string, employeeId?: string) {
  let q: FirebaseFirestore.Query = db.collection("attendance").where("organizationId", "==", org);
  if (employeeId) q = q.where("employeeId", "==", employeeId);
  return group(await q.where("date", ">=", from).where("date", "<=", to).get());
}

export type OrgLeave = LeaveRow & { employeeId: string; employeeName: string };
export function toLeave(id: string, x: Doc): OrgLeave {
  return {
    id, employeeId: x.employeeId, employeeName: x.employeeName || "", type: x.type, from: x.from, to: x.to, halfDay: !!x.halfDay, days: num(x.days),
    reason: x.reason || "", status: x.status, createdAt: toMs(x.createdAt), decidedAt: toMs(x.decidedAt), decisionNote: x.decisionNote || null
  };
}
/** All leave requests of the organization (single equality filter; sorted in memory). */
export async function orgLeaves(org: string, status?: string) {
  let q: FirebaseFirestore.Query = db.collection("leave_requests").where("organizationId", "==", org);
  if (status) q = q.where("status", "==", status);
  return (await q.get()).docs.map(d => toLeave(d.id, d.data())).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}
/** employeeId → date → approved leave. */
export function leaveIndex(leaves: OrgLeave[]) {
  const m = new Map<string, Map<string, OrgLeave>>();
  for (const l of leaves) if (l.status === "approved") {
    if (!m.has(l.employeeId)) m.set(l.employeeId, new Map());
    for (let d = l.from; d <= l.to; d = addDays(d, 1)) m.get(l.employeeId)!.set(d, l);
  }
  return m;
}

export type OrgTask = TaskRow & { assigneeEmployeeId: string; assigneeName: string; department: string; groupId: string | null; overdue: boolean };
export async function orgTasks(org: string): Promise<OrgTask[]> {
  const t = today();
  const snap = await db.collection("employee_tasks").where("organizationId", "==", org).get();
  return snap.docs.map(d => {
    const x = d.data(), task = toTask(d.id, x);
    return { ...task, assigneeEmployeeId: x.assigneeEmployeeId, assigneeName: x.assigneeName || "", department: x.department || "", groupId: x.groupId || null,
      overdue: task.status !== "completed" && !!task.dueDate && task.dueDate < t };
  }).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

// ---------- live sessions ----------
export type Live = {
  status: "active" | "idle" | "on_break" | "disconnected" | "offline"; sessionId: string | null; loginAt: number | null; lastHeartbeatAt: number | null;
  breakStartedAt: number | null; breakType: string | null; device: { browser?: string; os?: string; deviceType?: string } | null; module: string | null;
  openSessions: number; stale: boolean; sessionActiveSeconds: number; sessionIdleSeconds: number; visibility: string | null;
};
const OFFLINE: Live = { status: "offline", sessionId: null, loginAt: null, lastHeartbeatAt: null, breakStartedAt: null, breakType: null, device: null, module: null, openSessions: 0, stale: false, sessionActiveSeconds: 0, sessionIdleSeconds: 0, visibility: null };

/**
 * Live state per employee from open sessions (status in active/idle/on_break/disconnected).
 * A session with no heartbeat for STALE_MS is "stale": shown as disconnected, its last heartbeat as last seen.
 * More than one open, fresh session = signed in on several devices.
 */
export async function liveByEmployee(org: string) {
  const snap = await db.collection("employee_sessions").where("organizationId", "==", org).where("status", "in", OPEN_STATUSES).get();
  const out = new Map<string, Live>();
  const now = Date.now();
  for (const d of snap.docs) {
    const s = d.data(), hb = toMs(s.lastHeartbeatAt);
    const stale = !hb || now - hb > STALE_MS;
    const cur = out.get(s.employeeId);
    const fresh = !stale ? 1 : 0;
    if (cur && (cur.lastHeartbeatAt || 0) >= (hb || 0)) { cur.openSessions += fresh; continue; }
    out.set(s.employeeId, {
      status: stale || s.status === "disconnected" ? "disconnected" : s.status, sessionId: d.id, loginAt: toMs(s.loginAt), lastHeartbeatAt: hb,
      breakStartedAt: toMs(s.breakStartedAt), breakType: s.currentBreakType || null, device: s.device || null, module: s.currentModule || null,
      openSessions: (cur?.openSessions || 0) + fresh, stale, sessionActiveSeconds: num(s.totalActiveSeconds), sessionIdleSeconds: num(s.totalIdleSeconds),
      visibility: s.lastVisibility || null
    });
  }
  return { get: (employeeId: string) => out.get(employeeId) || OFFLINE, all: out };
}

// ---------- attendance rows ----------
export type DayRow = {
  date: string; status: string; workingDay: boolean; checkInAt: number | null; checkOutAt: number | null; lateMinutes: number; earlyMinutes: number;
  activeSeconds: number; idleSeconds: number; breakSeconds: number; workedSeconds: number; overtimeSeconds: number; leaveType: string | null; sessions: number; edited: boolean;
};
/** One employee's attendance for each date, computed exactly like the employee panel does (same policy functions). */
export function dayRows(employeeId: string, dates: string[], sums: ByEmpDate, att: ByEmpDate, leaves: Map<string, Map<string, OrgLeave>>, settings: Settings): DayRow[] {
  const t = today();
  const S = sums.get(employeeId), A = att.get(employeeId), L = leaves.get(employeeId);
  return dates.map(date => {
    const s = S?.get(date) || {}, a = A?.get(date) || {}, leave = L?.get(date) || null;
    const active = num(s.activeSeconds), idle = num(s.idleSeconds), worked = active + idle;
    const checkOut = Math.max(toMs(a.checkOutAt) || 0, toMs(s.lastActivityAt) || 0) || null;
    return {
      date, status: a.statusOverride || classifyDay({ date, today: t, workedSeconds: worked, leave: leave ? { halfDay: leave.halfDay } : null, settings }),
      workingDay: isWorkingDay(date, settings), checkInAt: toMs(a.checkInAt) || toMs(s.firstActivityAt), checkOutAt: checkOut,
      lateMinutes: num(a.lateMinutes), earlyMinutes: date < t || a.loggedOut ? num(a.earlyMinutes) : 0,
      activeSeconds: active, idleSeconds: idle, breakSeconds: num(s.breakSeconds), workedSeconds: worked,
      overtimeSeconds: overtimeSeconds(worked, settings), leaveType: leave?.type || null, sessions: num(a.sessions), edited: !!a.editedBy
    };
  });
}

export type Agg = {
  present: number; halfDay: number; absent: number; leave: number; late: number; early: number; daysWorked: number;
  workedSeconds: number; activeSeconds: number; idleSeconds: number; breakSeconds: number; overtimeSeconds: number;
  attendancePercent: number | null; focusRatio: number | null; avgPerDaySeconds: number;
};
export function aggregate(rows: DayRow[]): Agg {
  const c = (st: string) => rows.filter(r => r.status === st).length;
  const sum = (k: keyof DayRow) => rows.reduce((a, r) => a + (r[k] as number), 0);
  const daysWorked = rows.filter(r => r.workedSeconds > 0).length;
  const worked = sum("workedSeconds");
  return {
    present: c("present"), halfDay: c("half_day"), absent: c("absent"), leave: c("leave"),
    late: rows.filter(r => r.lateMinutes > 0).length, early: rows.filter(r => r.earlyMinutes > 0).length, daysWorked,
    workedSeconds: worked, activeSeconds: sum("activeSeconds"), idleSeconds: sum("idleSeconds"), breakSeconds: sum("breakSeconds"), overtimeSeconds: sum("overtimeSeconds"),
    attendancePercent: attendancePercent(rows.map(r => r.status as never)), focusRatio: focusRatio(sum("activeSeconds"), sum("idleSeconds")),
    avgPerDaySeconds: daysWorked ? Math.round(worked / daysWorked) : 0
  };
}

/** Everything needed for attendance-style views of a set of employees over a range (3 queries total). */
export async function attendanceData(org: string, from: string, to: string, employeeId?: string) {
  const [sums, att, leaves] = await Promise.all([summariesInRange(org, from, to, { employeeId }), attendanceInRange(org, from, to, employeeId), orgLeaves(org, "approved")]);
  return { sums, att, leaves: leaveIndex(leaves) };
}

/** Task completion for an employee within a range: tasks due (or completed) in it. */
export function taskStats(tasks: OrgTask[], from: string, to: string) {
  const inRange = tasks.filter(t => (t.dueDate && t.dueDate >= from && t.dueDate <= to) || (t.completedAt && orgDateParts(new Date(t.completedAt)).date >= from && orgDateParts(new Date(t.completedAt)).date <= to));
  const completed = inRange.filter(t => t.status === "completed");
  const onTime = completed.filter(t => !t.dueDate || !t.completedAt || orgDateParts(new Date(t.completedAt)).date <= t.dueDate);
  return {
    total: inRange.length, completed: completed.length, overdue: inRange.filter(t => t.overdue).length,
    completionRate: inRange.length ? Math.round((completed.length / inRange.length) * 1000) / 10 : null,
    onTimeRate: completed.length ? Math.round((onTime.length / completed.length) * 1000) / 10 : null
  };
}

export const dirName = (e: Pick<DirEmployee, "name" | "email">) => e.name || e.email;
