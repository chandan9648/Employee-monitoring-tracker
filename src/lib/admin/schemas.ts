import { z } from "zod";
import { ALL_PERMISSIONS, ROLES } from "@/lib/admin/permissions";
import { REPORT_KEYS } from "@/lib/admin/report-keys";
import { MAX_IP_RULES, parseIpRule } from "@/lib/security/ip-core";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM");
const text = (max: number) => z.string().trim().max(max);
const photo = z.union([z.literal(""), z.string().startsWith("data:image/jpeg;base64,").max(80_000)]);
const id = z.string().trim().min(1).max(128);
/** Allowed IP addresses: IPv4, IPv4 CIDR range or IPv6; normalized and de-duplicated. Empty = any network. */
const allowedIps = z.array(z.string().max(64)).max(MAX_IP_RULES, `At most ${MAX_IP_RULES} IP addresses`).transform((list, ctx) => {
  const out: string[] = [];
  for (const raw of list) {
    const r = parseIpRule(raw);
    if (!r) { ctx.addIssue({ code: "custom", message: `“${raw.slice(0, 40)}” isn’t a valid IP address or range` }); return z.NEVER; }
    if (!out.includes(r)) out.push(r);
  }
  return out;
});

export const employeeCreateSchema = z.object({
  name: text(80).min(2, "Name is too short"),
  email: z.string().trim().toLowerCase().email().max(120),
  /** Optional: without it a random password is set and a reset email lets the employee choose one. */
  password: z.string().min(8, "Password must be at least 8 characters").max(100).optional(),
  employeeId: z.string().trim().regex(/^[A-Za-z0-9_-]{2,24}$/, "Employee ID: 2–24 letters, digits, - or _").optional(),
  role: z.enum(ROLES).default("employee"),
  department: text(60).default(""),
  designation: text(60).default(""),
  phone: z.string().trim().regex(/^[+0-9 ()-]{0,20}$/, "Invalid phone number").default(""),
  joiningDate: date.optional(),
  reportingManagerUid: id.nullable().optional(),
  location: text(80).nullable().optional(),
  shiftId: id.nullable().optional(),
  photo: photo.optional(),
  allowedIps: allowedIps.optional()
});

export const employeeUpdateSchema = z.object({
  name: text(80).min(2).optional(),
  email: z.string().trim().toLowerCase().email().max(120).optional(),
  phone: z.string().trim().regex(/^[+0-9 ()-]{0,20}$/, "Invalid phone number").optional(),
  department: text(60).optional(),
  designation: text(60).optional(),
  joiningDate: date.nullable().optional(),
  reportingManagerUid: id.nullable().optional(),
  location: text(80).nullable().optional(),
  shiftId: id.nullable().optional(),
  photo: photo.optional(),
  role: z.enum(ROLES).optional(),
  disabled: z.boolean().optional(),
  password: z.string().min(8).max(100).optional(),
  allowedIps: allowedIps.optional(),
  leaveQuota: z.object({ casual: z.number().min(0).max(365), sick: z.number().min(0).max(365), paid: z.number().min(0).max(365) }).nullable().optional()
}).refine(v => Object.keys(v).length > 0, "Nothing to update");

const priority = z.enum(["low", "medium", "high", "urgent"]);
export const taskCreateSchema = z.object({
  title: text(140).min(3, "Title is too short"),
  description: text(4000).default(""),
  priority: priority.default("medium"),
  dueDate: date.optional(),
  assigneeEmployeeIds: z.array(id).max(500).default([]),
  department: text(60).optional()
}).refine(v => v.assigneeEmployeeIds.length || v.department, "Choose at least one employee or a department");

export const taskPatchSchema = z.object({
  title: text(140).min(3).optional(),
  description: text(4000).optional(),
  priority: priority.optional(),
  dueDate: date.nullable().optional(),
  status: z.enum(["pending", "in_progress", "completed"]).optional(),
  progress: z.number().int().min(0).max(100).optional(),
  assigneeEmployeeId: id.optional(),
  completionNote: text(1000).optional()
}).refine(v => Object.keys(v).length > 0, "Nothing to update");

export const decisionSchema = z.object({
  status: z.enum(["approved", "rejected"]),
  note: text(500).default("")
});

export const attendanceEditSchema = z.object({
  checkIn: hhmm.nullable().optional(),
  checkOut: hhmm.nullable().optional(),
  note: text(500).min(3, "Give a reason for the change")
});

export const departmentSchema = z.object({
  name: text(60).min(2, "Name is too short"),
  description: text(300).default(""),
  headUid: id.nullable().optional(),
  designations: z.array(text(60).min(1)).max(50).default([])
});
export const departmentPatchSchema = departmentSchema.partial().extend({
  /** Moves these employees (uids) into the department. */
  addMembers: z.array(id).max(500).optional()
});

export const holidaySchema = z.object({ date, name: text(80).min(2), optional: z.boolean().default(false) });
export const shiftSchema = z.object({
  name: text(60).min(2), start: hhmm, end: hhmm,
  lateGraceMinutes: z.number().int().min(0).max(240).default(15), earlyLeaveGraceMinutes: z.number().int().min(0).max(240).default(15)
});

export const rolePermissionsSchema = z.object({
  role: z.enum(["admin", "hr"]),
  permissions: z.array(z.enum(ALL_PERMISSIONS as [string, ...string[]])).max(ALL_PERMISSIONS.length)
});

const minutes = z.number().int().min(0).max(1440);
export const settingsPatchSchema = z.object({
  policy: z.object({
    shift: z.object({ start: hhmm, end: hhmm, lateGraceMinutes: minutes, earlyLeaveGraceMinutes: minutes }).optional(),
    workingDays: z.array(z.number().int().min(0).max(6)).max(7).optional(),
    presentMinHours: z.number().min(0).max(24).optional(),
    halfDayMinHours: z.number().min(0).max(24).optional(),
    expectedDailyHours: z.number().min(0).max(24).optional(),
    overtimeAfterHours: z.number().min(0).max(24).optional(),
    leavePolicy: z.object({ casual: z.number().min(0).max(365), sick: z.number().min(0).max(365), paid: z.number().min(0).max(365) }).optional(),
    breakLimits: z.object({ lunch: minutes, tea: minutes, personal: minutes, dailyTotal: minutes }).optional(),
    idleReminderMinutes: minutes.optional(),
    idleThresholdSeconds: z.number().int().min(30).max(1800).optional(),
    activityIntervalSeconds: z.union([z.literal(5), z.literal(10)]).optional(),
    sessionTimeoutMinutes: minutes.optional(),
    excessiveIdleMinutes: minutes.optional(),
    performanceWeights: z.object({ attendance: z.number().min(0).max(100), focus: z.number().min(0).max(100), hours: z.number().min(0).max(100), tasks: z.number().min(0).max(100) })
      .refine(w => w.attendance + w.focus + w.hours + w.tasks === 100, "Performance weights must add up to 100").optional(),
    hrContact: z.object({ name: text(80), email: z.string().trim().email().max(120), phone: text(30) }).nullable().optional()
  }).optional(),
  company: z.object({
    company: z.object({ name: text(120), legalName: text(160), email: z.union([z.literal(""), z.string().trim().email().max(120)]), phone: text(30), website: text(160), address: text(300) }).partial().optional(),
    locations: z.array(z.object({ id: text(40).min(1), name: text(80).min(1), address: text(300) })).max(100).optional(),
    notificationPrefs: z.record(z.string(), z.boolean()).optional(),
    retentionDays: z.number().int().min(30).max(3650).optional(),
    transparencyPolicy: text(5000).optional(),
    geofence: z.object({
      enabled: z.boolean(),
      latitude: z.number().min(-90).max(90).nullable(),
      longitude: z.number().min(-180).max(180).nullable(),
      radiusMeters: z.number().min(10).max(50_000),
      maxAccuracyMeters: z.number().min(5).max(5_000)
    }).refine(g => !g.enabled || (g.latitude !== null && g.longitude !== null), "Set the office latitude and longitude before turning GPS verification on").optional()
  }).optional()
}).refine(v => v.policy || v.company, "Nothing to update");

export const exportSchema = z.object({
  type: z.enum(REPORT_KEYS),
  format: z.enum(["csv", "xlsx", "pdf"]),
  preset: z.enum(["today", "yesterday", "7d", "30d", "90d"]).optional(),
  from: date.optional(),
  to: date.optional(),
  department: text(60).optional(),
  employeeId: text(128).optional()
});

export const auditEventSchema = z.object({ event: z.enum(["login", "logout"]) });

export const zodError = (e: z.ZodError) => e.issues.map(i => (i.path.length ? `${i.path.join(".")}: ${i.message}` : i.message)).join("; ");
