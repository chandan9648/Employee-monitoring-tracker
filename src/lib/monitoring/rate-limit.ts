import "server-only";
import type { NextRequest } from "next/server";

/**
 * Sliding-window rate limiter kept in server memory (per instance). It stops floods and scripted abuse from one
 * user or IP; for multi-instance deployments add an edge/WAF limit (Vercel Firewall, Cloud Armor, Cloudflare) too.
 */
const windows = new Map<string, number[]>();
let lastSweep = 0;
/** Hard cap on tracked keys, so rotating spoofed IPs can’t grow memory without bound. */
const MAX_KEYS = 50_000;

export class RateLimitError extends Error {
  constructor(public retryAfter: number) { super("RATE_LIMITED"); }
}

/** Records a hit for `key`; throws RateLimitError when more than `limit` hits fall inside `windowMs`. */
export function rateLimit(key: string, limit: number, windowMs = 60_000) {
  const now = Date.now();
  const hits = (windows.get(key) || []).filter(t => now - t < windowMs);
  if (hits.length >= limit) {
    windows.set(key, hits);
    throw new RateLimitError(Math.max(1, Math.ceil((hits[0] + windowMs - now) / 1000)));
  }
  hits.push(now);
  windows.set(key, hits);
  // Drop idle keys now and then (or at once when the map is too big) so memory stays bounded.
  if (now - lastSweep > 60_000 || windows.size > MAX_KEYS) {
    lastSweep = now;
    for (const [k, v] of windows) if (!v.length || now - v[v.length - 1] > windowMs) windows.delete(k);
    // Still too many live keys: forget the oldest ones (Map keeps insertion order).
    if (windows.size > MAX_KEYS) for (const k of [...windows.keys()].slice(0, windows.size - MAX_KEYS)) windows.delete(k);
  }
}

export function ipOf(request: NextRequest) {
  return (request.headers.get("x-forwarded-for")?.split(",")[0] || request.headers.get("x-real-ip") || "local").trim().slice(0, 64);
}

/** Limits, per minute. The tracker sends ~6–12 batches + 2 heartbeats a minute, well under the per-user limit. */
export const LIMITS = {
  /** Every API call from one IP, checked before the token is verified (protects token verification itself). */
  ip: 900,
  /** Every API call from one signed-in user. */
  user: 300,
  /** Employee actions that create records: leave, corrections, support tickets, breaks, profile changes. */
  employeeWrite: 30,
  /** Admin data reads and writes. */
  admin: 240,
  /** File exports (heavy queries + file generation). */
  export: 10,
  /** Password reset emails, password changes, account creation. */
  sensitive: 20,
  /** Subscription creation, plan changes, cancellation, checkout verification. */
  billing: 10
} as const;

/** Applies a named limit to the user: `rateLimitUser(user.uid, "export")`. */
export function rateLimitUser(uid: string, bucket: keyof typeof LIMITS) {
  rateLimit(`${bucket}:${uid}`, LIMITS[bucket]);
}
