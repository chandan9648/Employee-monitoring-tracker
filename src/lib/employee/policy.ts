// Attendance, leave and break rules. Pure functions (no Firebase, no path aliases) so they can be unit-tested
// with `node --test`. Organization overrides live in Firestore at monitoring_settings/{organizationId}.

export type LeaveType = "casual" | "sick" | "paid";
export type BreakType = "lunch" | "tea" | "personal";
export type DayStatus = "present" | "half_day" | "absent" | "leave" | "weekend" | "holiday" | "upcoming" | "in_progress";

export const LEAVE_TYPES: LeaveType[] = ["casual", "sick", "paid"];
export const BREAK_TYPES: BreakType[] = ["lunch", "tea", "personal"];

export type Settings = {
  shift: { start: string; end: string; lateGraceMinutes: number; earlyLeaveGraceMinutes: number };
  /** 0 = Sunday … 6 = Saturday */
  workingDays: number[];
  holidays: string[];
  /** Tracked hours (active + idle) needed for a full "present" day; any less (but > 0) is a half day. */
  presentMinHours: number;
  expectedDailyHours: number;
  /** Days per calendar year. */
  leavePolicy: Record<LeaveType, number>;
  /** Minutes. dailyTotal caps all breaks together. */
  breakLimits: Record<BreakType, number> & { dailyTotal: number };
  idleReminderMinutes: number;
  hrContact: { name: string; email: string; phone: string } | null;
  /** A past day with less tracked time than this (but > 0) is absent instead of a half day. 0 = any work counts. */
  halfDayMinHours: number;
  /** Tracked hours beyond this in a day count as overtime. */
  overtimeAfterHours: number;
  /** No mouse/keyboard/scroll input for this long marks the employee idle (tracker). */
  idleThresholdSeconds: number;
  /** How often the tracker reports activity (5 or 10 seconds). */
  activityIntervalSeconds: 5 | 10;
  /** End a session after this many minutes of continuous idle. 0 = never. */
  sessionTimeoutMinutes: number;
  /** Admins are alerted when an employee's idle time today passes this. */
  excessiveIdleMinutes: number;
  /** Weights (summing to 100) of the transparent performance score. Clicks/keys are never part of it. */
  performanceWeights: { attendance: number; focus: number; hours: number; tasks: number };
};

export const DEFAULT_SETTINGS: Settings = {
  shift: { start: "09:30", end: "18:30", lateGraceMinutes: 15, earlyLeaveGraceMinutes: 15 },
  workingDays: [1, 2, 3, 4, 5, 6],
  holidays: [],
  presentMinHours: 6,
  expectedDailyHours: 8,
  leavePolicy: { casual: 12, sick: 10, paid: 15 },
  breakLimits: { lunch: 45, tea: 15, personal: 15, dailyTotal: 75 },
  idleReminderMinutes: 10,
  hrContact: null,
  halfDayMinHours: 0,
  overtimeAfterHours: 9,
  idleThresholdSeconds: 60,
  activityIntervalSeconds: 10,
  sessionTimeoutMinutes: 0,
  excessiveIdleMinutes: 60,
  performanceWeights: { attendance: 30, focus: 30, hours: 25, tasks: 15 }
};

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;
const isHHMM = (v: unknown): v is string => typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** Overlays a stored settings document on the defaults, ignoring malformed values. */
export function mergeSettings(raw: Record<string, unknown> | undefined): Settings {
  const s = structuredClone(DEFAULT_SETTINGS);
  if (!raw) return s;
  const shift = (raw.shift || {}) as Record<string, unknown>;
  if (isHHMM(shift.start)) s.shift.start = shift.start;
  if (isHHMM(shift.end)) s.shift.end = shift.end;
  if (isNum(shift.lateGraceMinutes)) s.shift.lateGraceMinutes = shift.lateGraceMinutes;
  if (isNum(shift.earlyLeaveGraceMinutes)) s.shift.earlyLeaveGraceMinutes = shift.earlyLeaveGraceMinutes;
  if (Array.isArray(raw.workingDays) && raw.workingDays.every(d => Number.isInteger(d) && d >= 0 && d <= 6)) s.workingDays = raw.workingDays as number[];
  if (Array.isArray(raw.holidays)) s.holidays = raw.holidays.filter(isDate);
  if (isNum(raw.presentMinHours)) s.presentMinHours = raw.presentMinHours;
  if (isNum(raw.expectedDailyHours)) s.expectedDailyHours = raw.expectedDailyHours;
  if (isNum(raw.idleReminderMinutes)) s.idleReminderMinutes = raw.idleReminderMinutes;
  const lp = (raw.leavePolicy || {}) as Record<string, unknown>;
  for (const t of LEAVE_TYPES) if (isNum(lp[t])) s.leavePolicy[t] = lp[t] as number;
  const bl = (raw.breakLimits || {}) as Record<string, unknown>;
  for (const t of [...BREAK_TYPES, "dailyTotal"] as const) if (isNum(bl[t])) s.breakLimits[t] = bl[t] as number;
  const hr = raw.hrContact as Record<string, unknown> | undefined;
  if (hr && typeof hr.email === "string") s.hrContact = { name: String(hr.name || "HR"), email: hr.email, phone: String(hr.phone || "") };
  if (isNum(raw.halfDayMinHours)) s.halfDayMinHours = Math.min(raw.halfDayMinHours, s.presentMinHours);
  if (isNum(raw.overtimeAfterHours)) s.overtimeAfterHours = raw.overtimeAfterHours;
  if (isNum(raw.idleThresholdSeconds)) s.idleThresholdSeconds = Math.min(1800, Math.max(30, raw.idleThresholdSeconds));
  if (raw.activityIntervalSeconds === 5 || raw.activityIntervalSeconds === 10) s.activityIntervalSeconds = raw.activityIntervalSeconds;
  if (isNum(raw.sessionTimeoutMinutes)) s.sessionTimeoutMinutes = raw.sessionTimeoutMinutes;
  if (isNum(raw.excessiveIdleMinutes)) s.excessiveIdleMinutes = raw.excessiveIdleMinutes;
  const w = (raw.performanceWeights || {}) as Record<string, unknown>;
  if (["attendance", "focus", "hours", "tasks"].every(k => isNum(w[k])) && ["attendance", "focus", "hours", "tasks"].reduce((a, k) => a + (w[k] as number), 0) > 0) {
    s.performanceWeights = { attendance: w.attendance as number, focus: w.focus as number, hours: w.hours as number, tasks: w.tasks as number };
  }
  return s;
}

export const hhmmToMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
export const minToHHMM = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

export function addDays(date: string, n: number) {
  const d = new Date(`${date}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10);
}
export const weekdayOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

/** All dates of a month "YYYY-MM". */
export function monthDays(month: string) {
  const [y, m] = month.split("-").map(Number);
  const n = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({ length: n }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`);
}

export const isWorkingDay = (date: string, s: Settings) => s.workingDays.includes(weekdayOf(date)) && !s.holidays.includes(date);

/** Working days a leave consumes (weekends and holidays are free). A half-day leave must be a single day. */
export function countLeaveDays(from: string, to: string, halfDay: boolean, s: Settings) {
  if (to < from) return 0;
  let n = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) if (isWorkingDay(d, s)) n++;
  return halfDay ? (n > 0 ? 0.5 : 0) : n;
}

/** Minutes late at check-in (0 when within the grace period). */
export const lateMinutes = (checkInMinute: number, s: Settings) =>
  Math.max(0, checkInMinute - (hhmmToMin(s.shift.start) + s.shift.lateGraceMinutes));
/** Minutes early at check-out (0 when within the grace period). */
export const earlyMinutes = (checkOutMinute: number, s: Settings) =>
  Math.max(0, hhmmToMin(s.shift.end) - s.shift.earlyLeaveGraceMinutes - checkOutMinute);

/**
 * Status of one calendar day.
 * - Approved full-day leave wins; a half-day leave plus some work is a half day.
 * - Worked (active + idle, never break) ≥ presentMinHours → present; ≥ halfDayMinHours (and > 0) → half day; less → absent.
 * - Today without a full day yet is "in_progress", never "absent".
 */
export function classifyDay(input: { date: string; today: string; workedSeconds: number; leave: { halfDay: boolean } | null; settings: Settings }): DayStatus {
  const { date, today, workedSeconds, leave, settings: s } = input;
  if (date > today) return leave ? "leave" : "upcoming";
  const full = workedSeconds >= s.presentMinHours * 3600;
  if (leave && !leave.halfDay) return "leave";
  if (full) return "present";
  if (leave?.halfDay) return "half_day";
  if (workedSeconds > 0 && date === today) return "in_progress";
  if (workedSeconds > 0 && workedSeconds >= s.halfDayMinHours * 3600) return "half_day";
  if (s.holidays.includes(date)) return "holiday";
  if (!s.workingDays.includes(weekdayOf(date))) return "weekend";
  return date === today ? "in_progress" : "absent";
}

/**
 * Attendance % over working days so far: (present + ½·half-day) ÷ (present + half-day + absent).
 * Leave, weekends, holidays and days not yet over are left out, so approved leave never lowers it.
 */
export function attendancePercent(statuses: DayStatus[]) {
  const p = statuses.filter(x => x === "present").length;
  const h = statuses.filter(x => x === "half_day").length;
  const a = statuses.filter(x => x === "absent").length;
  const denom = p + h + a;
  return denom ? Math.round(((p + h * 0.5) / denom) * 1000) / 10 : null;
}

/** Share of tracked time that was active. Clicks and key counts are deliberately not part of it. */
export const focusRatio = (activeSeconds: number, idleSeconds: number) =>
  activeSeconds + idleSeconds > 0 ? Math.round((activeSeconds / (activeSeconds + idleSeconds)) * 1000) / 10 : null;

/** Tracked time beyond the overtime threshold for one day. */
export const overtimeSeconds = (workedSeconds: number, s: Settings) => Math.max(0, workedSeconds - s.overtimeAfterHours * 3600);

/**
 * Transparent performance score (0–100): a weighted average of attendance %, focus ratio (active ÷ tracked),
 * hours achieved against the expected daily hours (capped at 100%) and task completion rate.
 * Components that can't be measured (null) are left out and the remaining weights re-normalised.
 * Mouse clicks and keyboard counts are deliberately not part of it.
 */
export function performanceScore(parts: { attendance: number | null; focus: number | null; hoursPercent: number | null; taskCompletion: number | null }, s: Settings) {
  const w = s.performanceWeights;
  const items: [number | null, number][] = [[parts.attendance, w.attendance], [parts.focus, w.focus], [parts.hoursPercent === null ? null : Math.min(100, parts.hoursPercent), w.hours], [parts.taskCompletion, w.tasks]];
  const used = items.filter(([v, wt]) => v !== null && wt > 0) as [number, number][];
  const total = used.reduce((a, [, wt]) => a + wt, 0);
  return total ? Math.round((used.reduce((a, [v, wt]) => a + v * wt, 0) / total) * 10) / 10 : null;
}
