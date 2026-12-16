import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import type { UserRecord } from "firebase-admin/auth";
import { adminAuth, db } from "@/lib/firebase/admin";
import { requireUser, requireAdmin } from "@/lib/monitoring/auth";
import { errorResponse } from "@/lib/monitoring/http";
import { createEmployeeSchema, updateEmployeeSchema } from "@/lib/monitoring/schemas";
import { orgDateParts } from "@/lib/monitoring/summary";
import { daySummaries, isAdminRole, listOrgMembers, toMs } from "@/lib/monitoring/members";
import { OPEN_STATUSES } from "@/lib/monitoring/sessions";

const STALE_MS = 90_000;

// Everyone in the caller's organization, with live status and today's activity.
export async function GET(request: NextRequest) {
  try {
    const user = await requireUser(request); requireAdmin(user);
    const members = await listOrgMembers(user.organizationId);
    const today = orgDateParts(new Date()).date;
    const [sums, open] = await Promise.all([
      daySummaries(user.organizationId, members.map(m => m.employeeId), today),
      db.collection("employee_sessions").where("organizationId", "==", user.organizationId).where("status", "in", OPEN_STATUSES).limit(1000).get()
    ]);
    // Latest open session per employee; one whose heartbeat stopped counts as offline.
    const live = new Map<string, { status: string; lastSeenAt: number | null; loginAt: number | null; breakStartedAt: number | null }>();
    for (const d of open.docs) {
      const s = d.data(); const hb = toMs(s.lastHeartbeatAt);
      const cur = live.get(s.employeeId);
      if (cur && (cur.lastSeenAt || 0) >= (hb || 0)) continue;
      live.set(s.employeeId, { status: hb && Date.now() - hb <= STALE_MS ? s.status : "offline", lastSeenAt: hb, loginAt: toMs(s.loginAt), breakStartedAt: toMs(s.breakStartedAt) });
    }
    const employees = members.map(m => ({
      ...m,
      live: m.disabled ? { status: "disabled", lastSeenAt: null, loginAt: null, breakStartedAt: null } : live.get(m.employeeId) || { status: "offline", lastSeenAt: null, loginAt: null, breakStartedAt: null },
      today: sums.get(m.employeeId)
    }));
    return NextResponse.json({ date: today, employees });
  } catch (e) { return errorResponse(e); }
}

function invalid(error: { issues: { path: (string | number)[]; message: string }[] }) {
  return NextResponse.json({ error: `Invalid payload — ${error.issues.map(i => `${i.path.join(".")}: ${i.message}`).join("; ")}` }, { status: 400 });
}

// Creates a login for a new employee and places them in the caller's organization.
export async function POST(request: NextRequest) {
  try {
    const user = await requireUser(request); requireAdmin(user);
    const parsed = createEmployeeSchema.safeParse(await request.json());
    if (!parsed.success) return invalid(parsed.error);
    const data = parsed.data;
    // HR may add staff, but only an admin may create another admin or HR user.
    if (user.role !== "admin" && isAdminRole(data.role)) throw new Error("FORBIDDEN");

    let created: UserRecord;
    try {
      created = await adminAuth.createUser({ email: data.email, password: data.password, displayName: data.name });
    } catch (caught) {
      const err = caught as { code?: string };
      if (err?.code === "auth/email-already-exists") return NextResponse.json({ error: "An account with this email already exists." }, { status: 409 });
      if (err?.code === "auth/invalid-password") return NextResponse.json({ error: "Password must be at least 8 characters." }, { status: 400 });
      throw err;
    }
    await adminAuth.setCustomUserClaims(created.uid, { role: data.role, organizationId: user.organizationId, employeeId: created.uid });
    await db.collection("employees").doc(created.uid).set({
      uid: created.uid, employeeId: created.uid, organizationId: user.organizationId,
      name: data.name, email: data.email, role: data.role, department: data.department, designation: data.designation, phone: data.phone,
      active: true, createdBy: user.uid, createdAt: FieldValue.serverTimestamp()
    });
    await audit(user, "employee.create", created.uid, { role: data.role });
    return NextResponse.json({ uid: created.uid, email: data.email, role: data.role }, { status: 201 });
  } catch (e) { return errorResponse(e); }
}

// Edits profile fields, role, password or enabled state of a member of the caller's organization.
export async function PATCH(request: NextRequest) {
  try {
    const user = await requireUser(request); requireAdmin(user);
    const parsed = updateEmployeeSchema.safeParse(await request.json());
    if (!parsed.success) return invalid(parsed.error);
    const { uid, disabled, role, password, name, department, designation, phone } = parsed.data;
    const target = await adminAuth.getUser(uid).catch(() => null);
    if (!target || target.customClaims?.organizationId !== user.organizationId) throw new Error("NOT_FOUND");
    const targetRole = String(target.customClaims?.role || "employee");
    // HR can't change admin/HR accounts or promote anyone to admin/HR.
    if (user.role !== "admin" && (isAdminRole(targetRole) || (role && isAdminRole(role)))) throw new Error("FORBIDDEN");
    if (uid === user.uid && (disabled || (role && role !== targetRole))) {
      return NextResponse.json({ error: "You cannot disable your own account or change your own role." }, { status: 400 });
    }

    const authUpdate: { disabled?: boolean; password?: string; displayName?: string } = {};
    if (disabled !== undefined) authUpdate.disabled = disabled;
    if (password) authUpdate.password = password;
    if (name) authUpdate.displayName = name;
    if (Object.keys(authUpdate).length) await adminAuth.updateUser(uid, authUpdate);
    if (role && role !== targetRole) await adminAuth.setCustomUserClaims(uid, { ...target.customClaims, role });
    // Disabling, a password reset or a role change signs the user out everywhere.
    if (disabled || password || (role && role !== targetRole)) await adminAuth.revokeRefreshTokens(uid);

    const profile: Record<string, unknown> = { updatedAt: FieldValue.serverTimestamp(), updatedBy: user.uid };
    if (name !== undefined) profile.name = name;
    if (department !== undefined) profile.department = department;
    if (designation !== undefined) profile.designation = designation;
    if (phone !== undefined) profile.phone = phone;
    if (role) profile.role = role;
    if (disabled !== undefined) profile.active = !disabled;
    await db.collection("employees").doc(uid).set(profile, { merge: true });

    const changed = Object.keys(parsed.data).filter(k => k !== "uid" && k !== "password");
    await audit(user, password ? "employee.password_reset" : "employee.update", uid, { changed });
    return NextResponse.json({ ok: true });
  } catch (e) { return errorResponse(e); }
}

function audit(user: { organizationId: string; uid: string }, action: string, targetUid: string, extra: Record<string, unknown> = {}) {
  return db.collection("audit_logs").add({ organizationId: user.organizationId, actorUid: user.uid, action, targetUid, ...extra, at: FieldValue.serverTimestamp() });
}
