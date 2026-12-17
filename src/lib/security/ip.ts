import "server-only";
import type { NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { db } from "@/lib/firebase/admin";
import { ipAllowed, normalizeIp } from "./ip-core";

/**
 * The caller's public IP for the per-account IP allow-list. Unlike the rate-limit key, this must not be spoofable:
 * - CLIENT_IP_HEADER (e.g. "x-vercel-forwarded-for", "x-real-ip", "cf-connecting-ip"): a header your host sets
 *   itself and never passes through from the client. Preferred when the host offers one.
 * - otherwise X-Forwarded-For counted from the right: TRUSTED_PROXY_HOPS (default 1) entries were appended by your
 *   own proxies, so the entry they appended is the client. Entries further left can be forged by the client.
 */
export function clientIp(request: NextRequest): string {
  const named = process.env.CLIENT_IP_HEADER?.trim().toLowerCase();
  if (named) return normalizeIp(request.headers.get(named)?.split(",")[0] || "") || "unknown";
  const hops = Math.max(1, Number(process.env.TRUSTED_PROXY_HOPS) || 1);
  const chain = (request.headers.get("x-forwarded-for") || "").split(",").map(s => s.trim()).filter(Boolean);
  if (chain.length) return normalizeIp(chain[Math.max(0, chain.length - hops)]);
  return normalizeIp(request.headers.get("x-real-ip") || "") || "unknown";
}

type Entry = { at: number; rules: string[]; lastIp: string | null };
const cache = new Map<string, Entry>();
const TTL = 30_000;

/** employees/{uid}.allowedIps (empty = any network) and the last IP seen, cached 30 s per server instance. */
export async function accountIpState(uid: string): Promise<Entry> {
  const hit = cache.get(uid);
  if (hit && Date.now() - hit.at < TTL) return hit;
  const x = (await db.collection("employees").doc(uid).get()).data() || {};
  const e = { at: Date.now(), rules: Array.isArray(x.allowedIps) ? x.allowedIps.filter((r: unknown): r is string => typeof r === "string") : [], lastIp: typeof x.lastIp === "string" ? x.lastIp : null };
  cache.set(uid, e);
  if (cache.size > 5000) cache.delete(cache.keys().next().value!);
  return e;
}
export const invalidateIpState = (uid: string) => cache.delete(uid);

const reported = new Map<string, number>();

/** Throws IP_NOT_ALLOWED when the account has an allow-list and the request comes from another network. */
export async function assertIpAllowed(user: { uid: string; organizationId: string; employeeId: string; role: string; name?: string; email?: string }, ip: string) {
  const { rules } = await accountIpState(user.uid);
  if (ipAllowed(ip, rules)) return;
  // Audit + alert admins, at most once per account and IP every 10 minutes (each blocked call would repeat it).
  const key = `${user.uid}|${ip}`;
  if (Date.now() - (reported.get(key) || 0) > 600_000) {
    reported.set(key, Date.now());
    if (reported.size > 5000) reported.delete(reported.keys().next().value!);
    void reportBlocked(user, ip).catch(e => console.error("ip block report failed", e));
  }
  throw new Error(`IP_NOT_ALLOWED:${ip}`);
}

async function reportBlocked(user: { uid: string; organizationId: string; employeeId: string; role: string; name?: string; email?: string }, ip: string) {
  const who = user.name || user.email || user.employeeId;
  await db.collection("audit_logs").add({
    organizationId: user.organizationId, actorUid: user.uid, actorName: who, actorEmail: user.email || null, actorRole: user.role,
    action: "auth.ip_blocked", category: "security", targetType: "account", targetId: user.uid, targetName: who, result: "denied",
    ip, details: { ip }, at: FieldValue.serverTimestamp()
  });
  // Imported lazily: admin/server imports monitoring/auth, which imports this module.
  const { notifyAdmins } = await import("@/lib/admin/server");
  const day = new Date().toISOString().slice(0, 10);
  await notifyAdmins(user.organizationId, [{
    key: `ipblock_${user.uid}_${ip}_${day}`,
    n: { type: "security", title: "Sign-in from an unapproved network", body: `${who} tried to use the app from IP ${ip}, which isn't on their allowed list. Access was blocked.`, link: "/admin/employees", employeeId: user.employeeId, employeeName: who }
  }]);
}

/** Remembers the last network an account used, so an admin can approve it from the employee form. */
export async function recordLastIp(uid: string, ip: string) {
  if (!ip || ip === "unknown") return;
  const s = await accountIpState(uid);
  if (s.lastIp === ip) return;
  await db.collection("employees").doc(uid).set({ lastIp: ip, lastIpAt: FieldValue.serverTimestamp() }, { merge: true });
  cache.set(uid, { ...s, lastIp: ip });
}
