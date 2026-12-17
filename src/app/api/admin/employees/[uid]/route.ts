import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminAuth, db } from "@/lib/firebase/admin";
import { errorResponse } from "@/lib/monitoring/http";
import { OPEN_STATUSES } from "@/lib/monitoring/sessions";
import { addDays } from "@/lib/employee/policy";
import { getSettings, getShifts, invalidateSettings, leaveBalance } from "@/lib/employee/server";
import { assignableRoles, canManageAccount } from "@/lib/admin/permissions";
import { employeeUpdateSchema, zodError } from "@/lib/admin/schemas";
import { adminAudit, directory, has, invalidateDirectory, must, notifyAdmins, requireAdminPerm } from "@/lib/admin/server";
import { liveByEmployee, orgLeaves, today } from "@/lib/admin/data";
import { employeeMetrics } from "@/lib/admin/reports";
import { countsTowardSeats } from "@/lib/billing/core";
import { releaseSeat, reserveSeat } from "@/lib/billing/server";
import { invalidateIpState } from "@/lib/security/ip";

type Params = { params: Promise<{ uid: string }> };

/** Loads an account of the caller's organization (users of other organizations look like they don't exist). */
async function target(org: string, uid: string) {
  const authUser = await adminAuth.getUser(uid).catch(() => null);
  if (!authUser || authUser.customClaims?.organizationId !== org) throw new Error("NOT_FOUND");
  const emp = (await directory(org)).find(e => e.uid === uid);
  if (!emp) throw new Error("NOT_FOUND");
  return { authUser, emp, role: String(authUser.customClaims?.role || "employee") };
}

// Full profile: account state, reporting line, shift, leave balance, live status and the last 30 days' metrics.
export async function GET(request: NextRequest, { params }: Params) {
  try {
    const { user } = await requireAdminPerm(request, "employees.view");
    const { uid } = await params;
    const org = user.organizationId;
    const { authUser, emp } = await target(org, uid);
    const t = today(), from = addDays(t, -29);
    const dates: string[] = []; for (let d = from; d <= t; d = addDays(d, 1)) dates.push(d);
    const [settings, shifts, dir, live, leaves] = await Promise.all([getSettings(org), getShifts(org), directory(org), liveByEmployee(org), orgLeaves(org)]);
    const [metrics] = await employeeMetrics(org, [emp], from, t, dates, settings);
    const mine = leaves.filter(l => l.employeeId === emp.employeeId);
    return NextResponse.json({
      employee: {
        ...emp, disabled: authUser.disabled, emailVerified: authUser.emailVerified, lastSignInAt: authUser.metadata.lastSignInTime || null,
        authCreatedAt: authUser.metadata.creationTime, shift: shifts.find(s => s.id === emp.shiftId) || null,
        reports: dir.filter(e => e.reportingManagerUid === uid).map(e => ({ uid: e.uid, name: e.name || e.email, designation: e.designation }))
      },
      live: live.get(emp.employeeId),
      last30: { ...metrics, days: undefined, daily: metrics.days.map(d => ({ date: d.date, status: d.status, workedSeconds: d.workedSeconds, activeSeconds: d.activeSeconds, idleSeconds: d.idleSeconds, breakSeconds: d.breakSeconds })) },
      leave: { balance: leaveBalance(mine, settings, emp.leaveQuota || undefined, t.slice(0, 4)), recent: mine.slice(0, 10) },
      policyShift: settings.shift
    });
  } catch (e) { return errorResponse(e); }
}

// Edits profile fields, reporting line, shift, photo, leave quota, role, password or enabled state.
export async function PATCH(request: NextRequest, { params }: Params) {
  try {
    const ctx = await requireAdminPerm(request, ["employees.edit", "employees.deactivate", "leave.approve"], { billingExempt: true });
    const { user } = ctx;
    const { uid } = await params;
    const parsed = employeeUpdateSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: zodError(parsed.error) }, { status: 400 });
    const d = parsed.data;
    const org = user.organizationId;
    const { authUser, emp, role: targetRole } = await target(org, uid);

    // Which permission each kind of change needs.
    const profileKeys = ["name", "email", "phone", "department", "designation", "joiningDate", "reportingManagerUid", "location", "shiftId", "photo", "role", "password", "allowedIps"] as const;
    if (profileKeys.some(k => d[k] !== undefined)) must(ctx, "employees.edit");
    if (d.disabled !== undefined) must(ctx, "employees.deactivate");
    if (d.leaveQuota !== undefined && !has(ctx, "leave.approve") && !has(ctx, "employees.edit")) throw new Error("FORBIDDEN");
    const deny = async (msg: string) => { await adminAudit(request, user, "employee.update", { targetUid: uid, targetName: emp.name, result: "denied", details: { reason: msg } }); return NextResponse.json({ error: msg }, { status: 403 }); };
    if (!canManageAccount(user.role, targetRole)) return deny("You can't change an account with a higher or equal role.");
    if (uid === user.uid && (d.disabled || (d.role && d.role !== targetRole))) return NextResponse.json({ error: "You can't disable your own account or change your own role." }, { status: 400 });
    if (d.role && d.role !== targetRole && !assignableRoles(user.role).includes(d.role)) return deny(`You can't assign the ${d.role.replace("_", " ")} role.`);
    // Network lock: Super Admin only, and never on their own account (they could lock themselves out).
    const ipsChanged = d.allowedIps !== undefined && JSON.stringify(d.allowedIps) !== JSON.stringify(emp.allowedIps);
    if (ipsChanged && user.role !== "super_admin") return deny("Only a Super Admin can change allowed IP addresses.");
    if (ipsChanged && uid === user.uid) return NextResponse.json({ error: "You can't restrict your own account to IP addresses." }, { status: 400 });

    const dir = await directory(org);
    const profile: Record<string, unknown> = { updatedAt: FieldValue.serverTimestamp(), updatedBy: user.uid };
    for (const k of ["name", "phone", "department", "designation", "joiningDate", "location", "shiftId"] as const) if (d[k] !== undefined) profile[k] = d[k];
    if (d.photo !== undefined) profile.photo = d.photo || null;
    if (d.leaveQuota !== undefined) profile.leaveQuota = d.leaveQuota;
    if (ipsChanged) profile.allowedIps = d.allowedIps;
    if (d.reportingManagerUid !== undefined) {
      if (d.reportingManagerUid === uid) throw new Error("BAD_REQUEST: An employee can't report to themselves");
      const m = d.reportingManagerUid ? dir.find(e => e.uid === d.reportingManagerUid) : null;
      if (d.reportingManagerUid && !m) throw new Error("BAD_REQUEST: Reporting manager not found");
      // Prevent cycles in the reporting hierarchy.
      for (let cur = m, hops = 0; cur && hops < 50; cur = dir.find(e => e.uid === cur!.reportingManagerUid), hops++) if (cur.uid === uid) throw new Error("BAD_REQUEST: That would create a reporting loop");
      profile.reportingManagerUid = m?.uid || null; profile.reportingManager = m ? m.name || m.email : null;
    }
    if (d.shiftId && !(await getShifts(org)).some(s => s.id === d.shiftId)) throw new Error("BAD_REQUEST: Shift not found");
    if (d.location && !ctx.company.locations.some(l => l.name === d.location)) throw new Error("BAD_REQUEST: Unknown office location");

    // Reactivating an account (or moving one off the Super Admin role) takes a seat: check the plan's employee limit.
    const nextRole = d.role || targetRole;
    const takesSeat = countsTowardSeats({ role: nextRole, active: d.disabled === undefined ? emp.active : !d.disabled }) && !countsTowardSeats({ role: targetRole, active: emp.active });
    const roleChanged = !!d.role && d.role !== targetRole;
    const seat = takesSeat ? await reserveSeat(org) : null;
    try {
      const authUpdate: { disabled?: boolean; password?: string; displayName?: string; email?: string } = {};
      if (d.disabled !== undefined) authUpdate.disabled = d.disabled;
      if (d.password) authUpdate.password = d.password;
      if (d.name) authUpdate.displayName = d.name;
      if (d.email && d.email !== authUser.email) { authUpdate.email = d.email; profile.email = d.email; }
      try { if (Object.keys(authUpdate).length) await adminAuth.updateUser(uid, authUpdate); }
      catch (err) { if ((err as { code?: string }).code === "auth/email-already-exists") return NextResponse.json({ error: "Another account already uses this email." }, { status: 409 }); throw err; }
      if (roleChanged) { await adminAuth.setCustomUserClaims(uid, { ...authUser.customClaims, role: d.role }); profile.role = d.role; }
      if (d.disabled !== undefined) profile.active = !d.disabled;
      // Disabling, a password change or a role change signs the user out everywhere.
      if (d.disabled || d.password || roleChanged) await adminAuth.revokeRefreshTokens(uid);
      await db.collection("employees").doc(uid).set(profile, { merge: true });
    } finally { await releaseSeat(org, seat); }
    if (d.shiftId !== undefined) invalidateSettings(org);
    if (ipsChanged) invalidateIpState(uid);
    invalidateDirectory(org);

    const changed = Object.keys(d).filter(k => k !== "password" && k !== "photo" && (k !== "allowedIps" || ipsChanged));
    const action = ipsChanged && !roleChanged && d.disabled === undefined && !d.password ? "employee.ip_restriction" : roleChanged ? "employee.role_change" : d.disabled !== undefined ? (d.disabled ? "employee.deactivate" : "employee.activate") : d.password ? "employee.password_set" : "employee.update";
    await adminAudit(request, user, action, { targetUid: uid, targetEmployeeId: emp.employeeId, targetName: emp.name || emp.email, details: { changed, ...(roleChanged ? { from: targetRole, to: d.role } : {}), ...(ipsChanged ? { allowedIps: { from: emp.allowedIps, to: d.allowedIps } } : {}) } });
    if (roleChanged || d.disabled) {
      await notifyAdmins(org, [{ n: { type: "security", title: roleChanged ? "Role changed" : "Account deactivated", body: `${user.name || user.email} ${roleChanged ? `changed ${emp.name || emp.email} from ${targetRole} to ${d.role}` : `deactivated ${emp.name || emp.email}`}.`, link: "/admin/audit", employeeId: emp.employeeId, employeeName: emp.name } }]);
    }
    return NextResponse.json({ ok: true });
  } catch (e) { return errorResponse(e); }
}

/**
 * Deletes the sign-in account and ends its sessions. The profile is kept (marked deleted) so attendance, activity
 * and audit history stay intact. Prefer deactivation when the person may return.
 */
export async function DELETE(request: NextRequest, { params }: Params) {
  try {
    const { user } = await requireAdminPerm(request, "employees.deactivate", { billingExempt: true });
    const { uid } = await params;
    const org = user.organizationId;
    const { emp, role } = await target(org, uid);
    if (uid === user.uid) return NextResponse.json({ error: "You can't delete your own account." }, { status: 400 });
    if (!canManageAccount(user.role, role)) {
      await adminAudit(request, user, "employee.delete", { targetUid: uid, targetName: emp.name, result: "denied" });
      return NextResponse.json({ error: "You can't delete an account with a higher or equal role." }, { status: 403 });
    }
    const open = await db.collection("employee_sessions").where("organizationId", "==", org).where("employeeId", "==", emp.employeeId).where("status", "in", OPEN_STATUSES).get();
    const batch = db.batch();
    for (const s of open.docs) batch.update(s.ref, { status: "ended", logoutAt: FieldValue.serverTimestamp(), logoutReason: "account_deleted", updatedAt: FieldValue.serverTimestamp() });
    batch.set(db.collection("employees").doc(uid), { deleted: true, active: false, currentSessionId: null, deletedAt: FieldValue.serverTimestamp(), deletedBy: user.uid }, { merge: true });
    await batch.commit();
    await adminAuth.deleteUser(uid);
    invalidateDirectory(org);
    await adminAudit(request, user, "employee.delete", { targetUid: uid, targetEmployeeId: emp.employeeId, targetName: emp.name || emp.email, details: { sessionsEnded: open.size } });
    await notifyAdmins(org, [{ n: { type: "security", title: "Account deleted", body: `${user.name || user.email} deleted ${emp.name || emp.email}'s account.`, link: "/admin/audit" } }]);
    return NextResponse.json({ ok: true });
  } catch (e) { return errorResponse(e); }
}
