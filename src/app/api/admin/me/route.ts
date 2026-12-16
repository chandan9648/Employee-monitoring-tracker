import { NextRequest, NextResponse } from "next/server";
import { errorResponse } from "@/lib/monitoring/http";
import { requireAdminPerm } from "@/lib/admin/server";
import { assignableRoles } from "@/lib/admin/permissions";

// The signed-in admin's role and effective permissions (the UI hides what they can't use; APIs enforce it).
export async function GET(request: NextRequest) {
  try {
    const { user, perms, company } = await requireAdminPerm(request);
    return NextResponse.json({
      uid: user.uid, role: user.role, organizationId: user.organizationId, permissions: perms,
      assignableRoles: assignableRoles(user.role), companyName: company.company.name || null,
      locations: company.locations.map(l => l.name), name: user.name || user.email || null
    });
  } catch (e) { return errorResponse(e); }
}
