import { NextRequest, NextResponse } from "next/server";
import { errorResponse } from "@/lib/monitoring/http";
import { adminAudit, requireAdminPerm, syncDirectory } from "@/lib/admin/server";

// Re-reads every Firebase Auth account of the organization into the employee directory (roles, enabled state).
export async function POST(request: NextRequest) {
  try {
    const { user } = await requireAdminPerm(request, "employees.edit", { bucket: "sensitive", billingExempt: true });
    const count = await syncDirectory(user.organizationId);
    await adminAudit(request, user, "employee.directory_sync", { details: { accounts: count } });
    return NextResponse.json({ ok: true, count });
  } catch (e) { return errorResponse(e); }
}
