import { z } from "zod";
import { ROLES } from "@/lib/admin/permissions";
import { COMPANY_SIZES } from "@/lib/organization/validation";

const text = (max: number) => z.string().trim().max(max);
const uid = z.string().trim().min(1).max(128);

export const inviteCreateSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(120),
  name: text(80).default(""),
  role: z.enum(ROLES),
  department: text(60).default(""),
  designation: text(60).default(""),
  /** Inviting another Super Admin must be confirmed explicitly (it grants full control of the organization). */
  confirmSuperAdmin: z.boolean().optional()
}).refine(v => v.role !== "super_admin" || v.confirmSuperAdmin === true, { message: "Confirm that this person should get full Super Admin control", path: ["confirmSuperAdmin"] });

export const inviteAcceptSchema = z.object({
  token: z.string().trim().min(10).max(300),
  name: text(80).min(2, "Enter your full name"),
  password: z.string().min(8, "Password must be at least 8 characters").max(100)
    .refine(p => /[a-z]/.test(p) && /[A-Z]/.test(p) && /\d/.test(p), "Password needs upper- and lowercase letters and a digit")
});

export const teamSchema = z.object({
  name: text(80).min(2, "Team name is too short"),
  description: text(500).default(""),
  department: text(60).default(""),
  leadUids: z.array(uid).max(10).default([]),
  memberUids: z.array(uid).max(500).default([])
});
export const teamPatchSchema = teamSchema.partial().refine(v => Object.keys(v).length > 0, "Nothing to update");

export const organizationPatchSchema = z.object({
  organizationName: text(120).min(2).optional(),
  industry: text(80).optional(),
  companySize: z.union([z.literal(""), z.enum(COMPANY_SIZES)]).optional(),
  timezone: text(60).optional()
}).refine(v => Object.keys(v).length > 0, "Nothing to update");

export const teamTaskSchema = z.object({
  title: text(140).min(3, "Title is too short"),
  description: text(4000).default(""),
  priority: z.enum(["low", "medium", "high", "urgent"]).default("medium"),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD").optional(),
  assigneeUids: z.array(uid).min(1, "Choose at least one team member").max(100)
});
