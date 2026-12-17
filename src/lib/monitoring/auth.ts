import "server-only";
import { NextRequest } from "next/server";
import { adminAppCheck, adminAuth } from "@/lib/firebase/admin";
import { LIMITS, ipOf, rateLimit } from "@/lib/monitoring/rate-limit";
import { assertSubscriptionAccess } from "@/lib/billing/state";
import { assertOrganizationActive } from "@/lib/organization/status";
import { assertIpAllowed, clientIp } from "@/lib/security/ip";

export type UserContext = {
  uid: string;
  employeeId: string;
  organizationId: string;
  role: string;
  email?: string;
  name?: string;
  /** SaaS operator (platform-wide billing console). Custom claim `platformAdmin: true`, never set by the app itself. */
  platformAdmin?: boolean;
};

/** Staff API calls that must keep working when the subscription lapses (closing an open work session). */
const SUBSCRIPTION_EXEMPT_PATHS = ["/api/monitoring/session/end"];
/** Calls an owner who has not verified their email may still make (to see the verification screen state). */
const UNVERIFIED_ALLOWED_PATHS = ["/api/admin/me", "/api/auth/check"];

/**
 * Verifies the Firebase ID token and derives identity from its custom claims only — never from the request body.
 * checkRevoked makes "log out from all devices", password resets and disabled accounts take effect immediately.
 */
export async function requireUser(request: NextRequest): Promise<UserContext> {
  // Per-IP limit first, so floods are rejected before any token verification work.
  rateLimit(`ip:${ipOf(request)}`, LIMITS.ip);
  const header = request.headers.get("authorization") || "";
  if (!header.startsWith("Bearer ")) throw new Error("UNAUTHORIZED");
  // Optional Firebase App Check: with APP_CHECK_ENFORCE=true every API call must come from the real web app.
  if (process.env.APP_CHECK_ENFORCE === "true") {
    const appCheck = request.headers.get("x-firebase-appcheck") || "";
    if (!appCheck) throw new Error("UNAUTHORIZED");
    await adminAppCheck.verifyToken(appCheck).catch(() => { throw new Error("UNAUTHORIZED"); });
  }
  const decoded = await adminAuth.verifyIdToken(header.slice(7), true).catch(() => { throw new Error("UNAUTHORIZED"); });
  const organizationId = String(decoded.organizationId || "");
  if (!organizationId) throw new Error("FORBIDDEN");
  rateLimit(`user:${decoded.uid}`, LIMITS.user);
  // Self-registered organization owners get full access only after confirming their email (claim set at signup).
  if (decoded.verifyEmail === true && !decoded.email_verified && !UNVERIFIED_ALLOWED_PATHS.includes(request.nextUrl.pathname)) throw new Error("EMAIL_NOT_VERIFIED");
  // A platform admin can suspend an organization; its members are then refused everywhere.
  await assertOrganizationActive(organizationId);
  const role = String(decoded.role || "employee");
  // Per-account network lock (employees/{uid}.allowedIps, set by a Super Admin): every API call is checked.
  await assertIpAllowed({ uid: decoded.uid, organizationId, employeeId: String(decoded.employeeId || decoded.uid), role, name: typeof decoded.name === "string" ? decoded.name : undefined, email: decoded.email }, clientIp(request));
  // Staff (monitored) accounts only use paid CRM features, so their APIs are gated by the company subscription here.
  // Admin-area roles are gated in requireAdminPerm, which leaves billing and account pages reachable.
  if (!["super_admin", "admin", "hr"].includes(role) && !SUBSCRIPTION_EXEMPT_PATHS.includes(request.nextUrl.pathname)) {
    await assertSubscriptionAccess(organizationId);
  }
  return {
    uid: decoded.uid,
    employeeId: String(decoded.employeeId || decoded.uid),
    organizationId,
    role,
    email: decoded.email, name: typeof decoded.name === "string" ? decoded.name : undefined,
    platformAdmin: decoded.platformAdmin === true
  };
}

export function requireAdmin(user: UserContext) {
  if (!["super_admin", "admin", "hr"].includes(user.role)) throw new Error("FORBIDDEN");
}

/** Employee self-service routes: staff roles only (admin/HR use their own area). */
export async function requireEmployee(request: NextRequest) {
  const user = await requireUser(request);
  if (!["employee", "manager", "tech"].includes(user.role)) throw new Error("FORBIDDEN");
  return user;
}
