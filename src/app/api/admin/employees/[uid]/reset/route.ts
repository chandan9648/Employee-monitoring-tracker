import { NextRequest, NextResponse } from "next/server";
import { adminAuth } from "@/lib/firebase/admin";
import { errorResponse } from "@/lib/monitoring/http";
import { canManageAccount } from "@/lib/admin/permissions";
import { adminAudit, requireAdminPerm } from "@/lib/admin/server";

/**
 * Authorizes and records a password-reset email. The browser then asks Firebase Auth to send the email
 * (Firebase delivers it with the project's template), so no mail server or reset link passes through here.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ uid: string }> }) {
  try {
    const { user } = await requireAdminPerm(request, "employees.edit", { bucket: "sensitive", billingExempt: true });
    const { uid } = await params;
    const t = await adminAuth.getUser(uid).catch(() => null);
    if (!t || t.customClaims?.organizationId !== user.organizationId || !t.email) throw new Error("NOT_FOUND");
    if (!canManageAccount(user.role, String(t.customClaims?.role || "employee"))) throw new Error("FORBIDDEN");
    await adminAudit(request, user, "employee.password_reset_email", { targetUid: uid, targetEmployeeId: String(t.customClaims?.employeeId || uid), targetName: t.displayName || t.email });
    return NextResponse.json({ email: t.email });
  } catch (e) { return errorResponse(e); }
}
