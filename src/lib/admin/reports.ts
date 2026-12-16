import "server-only";
import { db } from "@/lib/firebase/admin";
import { num, toMs } from "@/lib/monitoring/members";
import { orgTimeToUtc } from "@/lib/monitoring/summary";
import { BREAK_TYPES, type Settings, focusRatio, performanceScore } from "@/lib/employee/policy";
import { getSettings } from "@/lib/employee/server";
import { type DirEmployee, activeStaff, filterStaff } from "@/lib/admin/server";
import { type Agg, type ByEmpDate, type DayRow, aggregate, attendanceData, dayRows, dirName, orgLeaves, orgTasks, rangeFrom, taskStats } from "@/lib/admin/data";
import type { Cell, Column, Report } from "@/lib/admin/export";

export type Metrics = Agg & {
  uid: string; employeeId: string; name: string; email: string; department: string; designation: string;
  hiddenSeconds: number; leftClicks: number; rightClicks: number; doubleClicks: number; keyboardInteractions: number; scrollEvents: number;
  breaks: number; breakByType: Record<string, number>; breakOverDays: number; modules: Record<string, number>;
  hoursPercent: number | null; tasks: ReturnType<typeof taskStats>; score: number | null; days: DayRow[];
};

/** Expected hours over the range = expected daily hours × working days that are not leave. */
function expectedSeconds(rows: DayRow[], s: Settings) {
  return rows.filter(r => r.workingDay && r.status !== "leave" && r.status !== "upcoming").length * s.expectedDailyHours * 3600;
}

/** Per-employee metrics for a range: attendance, time, interactions (reported separately), breaks, tasks and score. */
export async function employeeMetrics(org: string, staff: DirEmployee[], from: string, to: string, dates: string[], settings: Settings) {
  // A single employee reads only their own documents; otherwise one range query for the organization.
  const [{ sums, att, leaves }, tasks] = await Promise.all([attendanceData(org, from, to, staff.length === 1 ? staff[0].employeeId : undefined), orgTasks(org)]);
  return staff.map(e => metricsFor(e, dates, sums, att, leaves, settings, tasks.filter(t => t.assigneeEmployeeId === e.employeeId), from, to));
}

function metricsFor(e: DirEmployee, dates: string[], sums: ByEmpDate, att: ByEmpDate, leaves: Parameters<typeof dayRows>[4], settings: Settings, tasks: Awaited<ReturnType<typeof orgTasks>>, from: string, to: string): Metrics {
  const rows = dayRows(e.employeeId, dates, sums, att, leaves, settings);
  const a = aggregate(rows);
  const S = sums.get(e.employeeId) || new Map();
  const tot = { hiddenSeconds: 0, leftClicks: 0, rightClicks: 0, doubleClicks: 0, keyboardInteractions: 0, scrollEvents: 0, breaks: 0 };
  const breakByType: Record<string, number> = {}, modules: Record<string, number> = {};
  let breakOverDays = 0;
  for (const s of S.values()) {
    for (const k of Object.keys(tot) as (keyof typeof tot)[]) tot[k] += num(s[k]);
    for (const [t, v] of Object.entries(s.breakByType || {})) breakByType[t] = (breakByType[t] || 0) + num(v);
    for (const [m, v] of Object.entries(s.modules || {})) modules[m] = (modules[m] || 0) + num(v);
    if (num(s.breakSeconds) > settings.breakLimits.dailyTotal * 60) breakOverDays++;
  }
  const exp = expectedSeconds(rows, settings);
  const hoursPercent = exp ? Math.round((a.workedSeconds / exp) * 1000) / 10 : null;
  const t = taskStats(tasks, from, to);
  return {
    ...a, ...tot, breakByType, breakOverDays, modules, hoursPercent, tasks: t, days: rows,
    uid: e.uid, employeeId: e.employeeId, name: dirName(e), email: e.email, department: e.department || "Unassigned", designation: e.designation,
    score: performanceScore({ attendance: a.attendancePercent, focus: a.focusRatio, hoursPercent, taskCompletion: t.completionRate }, settings)
  };
}

// ---------- reports ----------
export const REPORT_TYPES = {
  attendance: "Attendance report",
  login_logout: "Login / logout report",
  working_hours: "Working hours report",
  activity: "Activity monitoring report",
  interactions: "Mouse & keyboard interaction report",
  breaks: "Break report",
  leave: "Leave report",
  tasks: "Task completion report",
  productivity: "Productivity report",
  department: "Department-wise report"
} as const;
export type ReportType = keyof typeof REPORT_TYPES;

const MAX_ROWS = 20_000;

/** Builds a report for the caller's organization. Filters: preset/from/to, department, employeeId. */
export async function buildReport(org: string, type: ReportType, params: URLSearchParams): Promise<Report> {
  const { from, to, dates } = rangeFrom(params, 92);
  const settings = await getSettings(org);
  const staff = filterStaff(await activeStaff(org), params);
  const scope = [params.get("department") && `Department: ${params.get("department")}`, params.get("employeeId") && staff[0] && `Employee: ${dirName(staff[0])}`].filter(Boolean).join(" · ");
  const subtitle = `${from === to ? from : `${from} to ${to}`}${scope ? ` · ${scope}` : ""}`;
  const ids = new Set(staff.map(s => s.employeeId));
  const byId = new Map(staff.map(s => [s.employeeId, s]));
  // Rows are projected onto the report's columns, so nothing else (e.g. per-day detail) leaves the server.
  const base = (cols: Column[], rows: object[]): Report => ({
    title: REPORT_TYPES[type], subtitle, columns: cols,
    rows: rows.slice(0, MAX_ROWS).map(r => Object.fromEntries(cols.map(c => [c.key, (r as Record<string, Cell>)[c.key] ?? null])))
  });
  const who: Column[] = [{ key: "employeeId", label: "Employee ID" }, { key: "name", label: "Employee" }, { key: "department", label: "Department" }];

  if (type === "login_logout") {
    const snap = await db.collection("employee_sessions").where("organizationId", "==", org)
      .where("loginAt", ">=", new Date(orgTimeToUtc(from, 0))).where("loginAt", "<", new Date(orgTimeToUtc(to, 24 * 60)))
      .orderBy("loginAt", "desc").limit(MAX_ROWS).get();
    const rows = snap.docs.map(d => d.data()).filter(s => ids.has(s.employeeId)).map(s => {
      const e = byId.get(s.employeeId)!, login = toMs(s.loginAt), out = toMs(s.logoutAt) || (s.status !== "ended" ? null : toMs(s.lastHeartbeatAt));
      return { employeeId: e.employeeId, name: dirName(e), department: e.department, login, logout: out, reason: s.status === "ended" ? (s.logoutReason || "ended") : `open (${s.status})`,
        duration: login && out ? Math.round((out - login) / 1000) : null, active: num(s.totalActiveSeconds), idle: num(s.totalIdleSeconds), breakS: num(s.totalBreakSeconds),
        device: [s.device?.browser, s.device?.os, s.device?.deviceType].filter(Boolean).join(" / ") };
    });
    return base([...who, { key: "login", label: "Login", type: "datetime" }, { key: "logout", label: "Logout", type: "datetime" }, { key: "reason", label: "End reason" },
      { key: "duration", label: "Duration", type: "hours" }, { key: "active", label: "Active", type: "hours" }, { key: "idle", label: "Idle", type: "hours" }, { key: "breakS", label: "Break", type: "hours" }, { key: "device", label: "Device" }], rows);
  }

  if (type === "leave") {
    const rows = (await orgLeaves(org)).filter(l => ids.has(l.employeeId) && l.from <= to && l.to >= from).map(l => {
      const e = byId.get(l.employeeId)!;
      return { employeeId: e.employeeId, name: dirName(e), department: e.department, type: l.type, from: l.from, to: l.to, days: l.days, status: l.status, reason: l.reason, applied: l.createdAt, decided: l.decidedAt, note: l.decisionNote || "" };
    });
    return base([...who, { key: "type", label: "Type" }, { key: "from", label: "From" }, { key: "to", label: "To" }, { key: "days", label: "Days", type: "number" }, { key: "status", label: "Status" },
      { key: "reason", label: "Reason" }, { key: "applied", label: "Applied", type: "datetime" }, { key: "decided", label: "Decided", type: "datetime" }, { key: "note", label: "Decision note" }], rows);
  }

  if (type === "tasks") {
    const rows = (await orgTasks(org)).filter(t => ids.has(t.assigneeEmployeeId) && ((t.dueDate && t.dueDate >= from && t.dueDate <= to) || (!t.dueDate && t.createdAt && t.createdAt >= orgTimeToUtc(from, 0) && t.createdAt < orgTimeToUtc(to, 1440)) || t.overdue))
      .map(t => { const e = byId.get(t.assigneeEmployeeId)!; return { employeeId: e.employeeId, name: dirName(e), department: e.department, title: t.title, priority: t.priority, status: t.overdue ? "overdue" : t.status, progress: t.progress, due: t.dueDate || "", completed: t.completedAt, note: t.completionNote }; });
    return base([...who, { key: "title", label: "Task" }, { key: "priority", label: "Priority" }, { key: "status", label: "Status" }, { key: "progress", label: "Progress", type: "percent" },
      { key: "due", label: "Due" }, { key: "completed", label: "Completed", type: "datetime" }, { key: "note", label: "Completion note" }], rows);
  }

  const metrics = await employeeMetrics(org, staff, from, to, dates, settings);

  if (type === "attendance") {
    const rows = metrics.flatMap(m => m.days.map(d => ({ employeeId: m.employeeId, name: m.name, department: m.department, date: d.date, status: d.status.replace("_", " "),
      checkIn: d.checkInAt, checkOut: d.checkOutAt, late: d.lateMinutes, early: d.earlyMinutes, worked: d.workedSeconds, overtime: d.overtimeSeconds, leave: d.leaveType || "" })));
    rows.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
    return base([{ key: "date", label: "Date" }, ...who, { key: "status", label: "Status" }, { key: "checkIn", label: "First login", type: "time" }, { key: "checkOut", label: "Last logout", type: "time" },
      { key: "late", label: "Late (min)", type: "number" }, { key: "early", label: "Early leave (min)", type: "number" }, { key: "worked", label: "Worked", type: "hours" }, { key: "overtime", label: "Overtime", type: "hours" }, { key: "leave", label: "Leave" }], rows);
  }
  if (type === "working_hours") {
    return base([...who, { key: "daysWorked", label: "Days worked", type: "number" }, { key: "workedSeconds", label: "Worked", type: "hours" }, { key: "activeSeconds", label: "Active", type: "hours" },
      { key: "idleSeconds", label: "Idle", type: "hours" }, { key: "avgPerDaySeconds", label: "Avg / day", type: "hours" }, { key: "overtimeSeconds", label: "Overtime", type: "hours" }, { key: "hoursPercent", label: "Of expected", type: "percent" }],
      metrics.map(m => ({ ...m })));
  }
  if (type === "activity") {
    return base([...who, { key: "activeSeconds", label: "Active", type: "hours" }, { key: "idleSeconds", label: "Idle", type: "hours" }, { key: "hiddenSeconds", label: "Tab hidden", type: "hours" },
      { key: "focusRatio", label: "Active share", type: "percent" }, { key: "topModule", label: "Most used module" }, { key: "daysWorked", label: "Days active", type: "number" }],
      metrics.map(m => ({ ...m, topModule: Object.entries(m.modules).sort((a, b) => b[1] - a[1])[0]?.[0] || "" })));
  }
  if (type === "interactions") {
    return base([...who, { key: "leftClicks", label: "Left clicks", type: "number" }, { key: "rightClicks", label: "Right clicks", type: "number" }, { key: "doubleClicks", label: "Double clicks", type: "number" },
      { key: "keyboardInteractions", label: "Keyboard interactions", type: "number" }, { key: "scrollEvents", label: "Scroll events", type: "number" }, { key: "perActiveHour", label: "Interactions / active hour", type: "number" }],
      metrics.map(m => ({ ...m, perActiveHour: m.activeSeconds ? Math.round((m.leftClicks + m.rightClicks + m.doubleClicks + m.keyboardInteractions + m.scrollEvents) / (m.activeSeconds / 3600)) : null })));
  }
  if (type === "breaks") {
    return base([...who, { key: "breaks", label: "Breaks", type: "number" }, ...BREAK_TYPES.map(t => ({ key: t, label: `${t[0].toUpperCase()}${t.slice(1)}`, type: "minutes" as const })),
      { key: "breakSeconds", label: "Total", type: "minutes" }, { key: "breakOverDays", label: "Days over daily limit", type: "number" }],
      metrics.map(m => ({ ...m, ...Object.fromEntries(BREAK_TYPES.map(t => [t, m.breakByType[t] || 0])) })));
  }
  if (type === "productivity") {
    return base([...who, { key: "attendancePercent", label: "Attendance", type: "percent" }, { key: "focusRatio", label: "Active share", type: "percent" }, { key: "hoursPercent", label: "Hours vs expected", type: "percent" },
      { key: "taskRate", label: "Task completion", type: "percent" }, { key: "score", label: "Score", type: "number" }],
      metrics.map(m => ({ ...m, taskRate: m.tasks.completionRate })).sort((a, b) => (b.score ?? -1) - (a.score ?? -1)));
  }
  // department
  const deps = new Map<string, Metrics[]>();
  for (const m of metrics) { if (!deps.has(m.department)) deps.set(m.department, []); deps.get(m.department)!.push(m); }
  const leaveRows = (await orgLeaves(org, "approved")).filter(l => ids.has(l.employeeId) && l.from <= to && l.to >= from);
  const rows = [...deps.entries()].map(([department, list]) => {
    const sum = (k: keyof Metrics) => list.reduce((a, m) => a + (m[k] as number), 0);
    const att = list.map(m => m.attendancePercent).filter((v): v is number => v !== null);
    const tTotal = list.reduce((a, m) => a + m.tasks.total, 0), tDone = list.reduce((a, m) => a + m.tasks.completed, 0);
    return { department, headcount: list.length, present: sum("present"), absent: sum("absent"), late: sum("late"),
      attendance: att.length ? Math.round((att.reduce((a, b) => a + b, 0) / att.length) * 10) / 10 : null, worked: sum("workedSeconds"),
      avg: list.length ? Math.round(sum("workedSeconds") / list.length) : 0, focus: focusRatio(sum("activeSeconds"), sum("idleSeconds")),
      taskRate: tTotal ? Math.round((tDone / tTotal) * 1000) / 10 : null, leaveDays: leaveRows.filter(l => byId.get(l.employeeId)?.department === department || (!byId.get(l.employeeId)?.department && department === "Unassigned")).reduce((a, l) => a + l.days, 0) };
  }).sort((a, b) => a.department.localeCompare(b.department));
  return base([{ key: "department", label: "Department" }, { key: "headcount", label: "Employees", type: "number" }, { key: "present", label: "Present days", type: "number" }, { key: "absent", label: "Absent days", type: "number" },
    { key: "late", label: "Late arrivals", type: "number" }, { key: "attendance", label: "Attendance", type: "percent" }, { key: "worked", label: "Worked", type: "hours" }, { key: "avg", label: "Worked / person", type: "hours" },
    { key: "focus", label: "Active share", type: "percent" }, { key: "taskRate", label: "Task completion", type: "percent" }, { key: "leaveDays", label: "Leave days", type: "number" }], rows);
}
