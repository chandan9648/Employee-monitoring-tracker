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
export const endSchema = z.object({
  sessionId: z.string().min(10).max(100),
  reason: z.enum(["user_logout", "session_expired"]).default("user_logout")
});
