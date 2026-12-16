import { z } from "zod";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM");
const text = (max: number) => z.string().trim().max(max);

export const breakStartSchema = z.object({ type: z.enum(["lunch", "tea", "personal"]) });

export const profilePatchSchema = z.object({
  phone: z.string().trim().regex(/^[+0-9 ()-]{0,20}$/, "Invalid phone number").optional(),
  // A small square JPEG made in the browser (≈160px). Stored in Firestore; no Storage bucket needed.
  photo: z.union([z.literal(""), z.string().startsWith("data:image/jpeg;base64,").max(80_000)]).optional()
}).refine(v => v.phone !== undefined || v.photo !== undefined, "Nothing to update");

export const correctionSchema = z.object({
  date,
  checkIn: hhmm.optional(),
  checkOut: hhmm.optional(),
  reason: text(500).min(10, "Explain what should be corrected (at least 10 characters)")
}).refine(v => v.checkIn || v.checkOut, "Give the correct check-in and/or check-out time")
  .refine(v => !v.checkIn || !v.checkOut || v.checkIn < v.checkOut, "Check-out must be after check-in");

export const taskPatchSchema = z.object({
  status: z.enum(["pending", "in_progress", "completed"]).optional(),
  progress: z.number().int().min(0).max(100).optional(),
  note: text(1000).optional()
}).refine(v => v.status !== undefined || v.progress !== undefined || v.note, "Nothing to update");

export const leaveSchema = z.object({
  type: z.enum(["casual", "sick", "paid"]),
  from: date,
  to: date,
  halfDay: z.boolean().default(false),
  reason: text(500).min(5, "Give a short reason")
}).refine(v => v.to >= v.from, { message: "End date must be on or after the start date", path: ["to"] })
  .refine(v => !v.halfDay || v.from === v.to, { message: "A half-day leave must be a single day", path: ["halfDay"] });

export const notificationPatchSchema = z.object({ read: z.boolean() });
export const reminderSchema = z.object({ type: z.enum(["idle", "break"]), minutes: z.number().int().min(1).max(1440), breakType: z.enum(["lunch", "tea", "personal"]).optional() });

export const supportSchema = z.object({
  category: z.enum(["general", "attendance_correction", "activity_dispute", "technical", "hr", "payroll"]),
  subject: text(120).min(4, "Subject is too short"),
  description: text(2000).min(10, "Describe the issue (at least 10 characters)"),
  priority: z.enum(["low", "medium", "high"]).default("medium"),
  relatedDate: date.optional()
});

/** Turns a Zod error into one readable sentence for the UI. */
export const zodMessage = (e: z.ZodError) => e.issues.map(i => i.message).join(". ");
