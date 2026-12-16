import "server-only";
import { NextRequest } from "next/server";
import { adminAppCheck, adminAuth } from "@/lib/firebase/admin";
import { LIMITS, ipOf, rateLimit } from "@/lib/monitoring/rate-limit";

export type UserContext = {
  uid: string;
  employeeId: string;
  organizationId: string;
  role: string;
  email?: string;
  name?: string;
};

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
  return {
    uid: decoded.uid,
    employeeId: String(decoded.employeeId || decoded.uid),
    organizationId,
    role: String(decoded.role || "employee"),
    email: decoded.email, name: typeof decoded.name === "string" ? decoded.name : undefined
  };
}

export function requireAdmin(user: UserContext) {
  if (!["super_admin", "admin", "hr"].includes(user.role)) throw new Error("FORBIDDEN");
}

/** Employee self-service routes: staff roles only (admin/HR use their own area). */
export async function requireEmployee(request: NextRequest) {
  const user = await requireUser(request);
  if (!["employee", "manager"].includes(user.role)) throw new Error("FORBIDDEN");
  return user;
}
