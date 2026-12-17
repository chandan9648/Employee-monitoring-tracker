import { z } from "zod";

export const startSchema = z.object({
  device: z.object({
    browser: z.string().max(80).optional(),
    os: z.string().max(80).optional(),
    deviceType: z.enum(["desktop", "tablet", "mobile", "unknown"]).default("unknown")
  }).default({ deviceType: "unknown" })
});

export const heartbeatSchema = z.object({
  sessionId: z.string().min(10).max(100),
  visibility: z.enum(["visible", "hidden"]).default("visible")
});

export const batchSchema = z.object({
  sessionId: z.string().min(10).max(100),
  idempotencyKey: z.string().min(8).max(120),
  intervalStartMs: z.number().int().positive(),
  intervalEndMs: z.number().int().positive(),
  counters: z.object({
    leftClicks: z.number().int().min(0).max(5000),
    rightClicks: z.number().int().min(0).max(5000),
    doubleClicks: z.number().int().min(0).max(5000),
    keyboardInteractions: z.number().int().min(0).max(10000),
    scrollEvents: z.number().int().min(0).max(5000)
  }),
  activeSeconds: z.number().int().min(0).max(10),
  idleSeconds: z.number().int().min(0).max(10),
  visibility: z.enum(["visible", "hidden"]),
  module: z.string().max(60).default("crm")
}).refine(v => v.intervalEndMs >= v.intervalStartMs && v.intervalEndMs - v.intervalStartMs <= 30000);
export const createEmployeeSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().toLowerCase().email().max(120),
  password: z.string().min(8).max(100),
  role: z.enum(["super_admin", "admin", "hr", "manager", "tech", "employee"]).default("employee"),
  department: z.string().trim().max(60).optional().default(""),
  designation: z.string().trim().max(60).optional().default(""),
  phone: z.string().trim().max(20).optional().default("")
});

export const updateEmployeeSchema = z.object({
  uid: z.string().min(10).max(128),
  disabled: z.boolean().optional(),
  name: z.string().trim().min(2).max(80).optional(),
  department: z.string().trim().max(60).optional(),
  designation: z.string().trim().max(60).optional(),
  phone: z.string().trim().max(20).optional(),
  role: z.enum(["super_admin", "admin", "hr", "manager", "tech", "employee"]).optional(),
  password: z.string().min(8).max(100).optional()
});

export const breakSchema = z.object({
  sessionId: z.string().min(10).max(100),
  action: z.enum(["start", "end"])
});

export const endSchema = z.object({
  sessionId: z.string().min(10).max(100),
  reason: z.enum(["user_logout", "session_expired", "idle_timeout"]).default("user_logout")
});
