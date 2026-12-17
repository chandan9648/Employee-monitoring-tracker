import { NextRequest, NextResponse } from "next/server";
import { errorResponse } from "@/lib/monitoring/http";
import { requireAdminPerm } from "@/lib/admin/server";
import { assignableRoles } from "@/lib/admin/permissions";
import { subscriptionAccess } from "@/lib/billing/state";

// The signed-in admin's role and effective permissions (the UI hides what they can't use; APIs enforce it),
// plus the company's subscription access so the console can show a billing banner. Exempt from the subscription guard.
export async function GET(request: NextRequest) {
  try {
    const { user, perms, company } = await requireAdminPerm(request, undefined, { billingExempt: true });
    const { billing, access } = await subscriptionAccess(user.organizationId);
    return NextResponse.json({
      uid: user.uid, role: user.role, organizationId: user.organizationId, permissions: perms,
      assignableRoles: assignableRoles(user.role), companyName: company.company.name || null,
      locations: company.locations.map(l => l.name), name: user.name || user.email || null,
      platformAdmin: user.platformAdmin === true,
      subscription: { status: access.effectiveStatus, allowed: access.allowed, reason: access.reason, accessUntil: access.accessUntil, planId: billing.planId, trialEndsAt: billing.trialEndsAt }
    });
  } catch (e) { return errorResponse(e); }
}
