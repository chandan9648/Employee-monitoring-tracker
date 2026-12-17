import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { errorResponse } from "@/lib/monitoring/http";
import { DEFAULT_ROLE_PERMISSIONS, ROLES, type Role, canEditRolePermissions, grantablePermissions, resolvePermissions } from "@/lib/admin/permissions";
import { rolePermissionsSchema, zodError } from "@/lib/admin/schemas";
import { adminAudit, companyRef, directory, invalidateCompany, notifyAdmins, requireAdminPerm } from "@/lib/admin/server";

// The permission matrix: each role's effective permissions, whether the caller may edit it, and member counts.
export async function GET(request: NextRequest) {
  try {
    const { user, perms, company } = await requireAdminPerm(request, ["roles.manage", "audit.view", "settings.manage"], { billingExempt: true });
    const dir = await directory(user.organizationId);
    return NextResponse.json({
      myRole: user.role, grantable: grantablePermissions(user.role, perms),
      roles: ROLES.map(role => ({
        role, permissions: resolvePermissions(role, company.rolePermissions), defaults: DEFAULT_ROLE_PERMISSIONS[role as Role],
        customized: Array.isArray(company.rolePermissions[role]), editable: canEditRolePermissions(user.role, perms, role),
        members: dir.filter(e => e.role === role).length
      }))
    });
  } catch (e) { return errorResponse(e); }
}

/**
 * Sets a role's permissions. Only roles strictly below the caller can be edited (nobody widens their own access),
 * and a permission the caller doesn't hold can be kept but never newly granted. ?reset=1 restores defaults.
 */
export async function PATCH(request: NextRequest) {
  try {
    const { user, perms, company } = await requireAdminPerm(request, "roles.manage", { bucket: "sensitive", billingExempt: true });
    const parsed = rolePermissionsSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: zodError(parsed.error) }, { status: 400 });
    const { role, permissions } = parsed.data;
    const before = resolvePermissions(role, company.rolePermissions);
    if (!canEditRolePermissions(user.role, perms, role)) {
      await adminAudit(request, user, "permission.change", { targetName: role, result: "denied", details: { permissions } });
      return NextResponse.json({ error: "You can only change the permissions of roles below your own." }, { status: 403 });
    }
    const grantable = new Set(grantablePermissions(user.role, perms));
    const illegal = permissions.filter(p => !grantable.has(p as never) && !before.includes(p as never));
    if (illegal.length) {
      await adminAudit(request, user, "permission.change", { targetName: role, result: "denied", details: { illegal } });
      return NextResponse.json({ error: `You can't grant permissions you don't have: ${illegal.join(", ")}` }, { status: 403 });
    }
    const reset = new URL(request.url).searchParams.get("reset") === "1";
    await companyRef(user.organizationId).set({ rolePermissions: { [role]: reset ? FieldValue.delete() : [...new Set(permissions)] } }, { merge: true });
    invalidateCompany(user.organizationId);
    const after = reset ? DEFAULT_ROLE_PERMISSIONS[role] : permissions;
    const added = after.filter(p => !before.includes(p as never)), removed = before.filter(p => !after.includes(p));
    await adminAudit(request, user, "permission.change", { targetName: role, details: { added, removed, reset } });
    await notifyAdmins(user.organizationId, [{ n: { type: "security", title: "Role permissions changed", body: `${user.name || user.email} changed ${role} permissions (+${added.length} / −${removed.length}).`, link: "/admin/roles" } }]);
    return NextResponse.json({ ok: true });
  } catch (e) { return errorResponse(e); }
}
