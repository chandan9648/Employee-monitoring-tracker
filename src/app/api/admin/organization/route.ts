import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { errorResponse } from "@/lib/monitoring/http";
import { adminAudit, companyRef, invalidateCompany, must, requireAdminPerm } from "@/lib/admin/server";
import { zodError } from "@/lib/admin/schemas";
import { organizationPatchSchema } from "@/lib/organization/schemas";
import { orgRef, organizationProfile, renameOrganization } from "@/lib/organization/server";

// The caller's organization profile. The organization ID shown here is the immutable tenant key; renaming never changes it.
export async function GET(request: NextRequest) {
  try {
    const { user } = await requireAdminPerm(request, undefined, { billingExempt: true });
    return NextResponse.json(await organizationProfile(user.organizationId));
  } catch (e) { return errorResponse(e); }
}

/** Organization-wide profile changes: settings.manage; renaming the organization is reserved for the Super Admin. */
export async function PATCH(request: NextRequest) {
  try {
    const ctx = await requireAdminPerm(request, "settings.manage", { bucket: "sensitive", billingExempt: true });
    const { user } = ctx;
    must(ctx, "settings.manage");
    const parsed = organizationPatchSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: zodError(parsed.error) }, { status: 400 });
    const d = parsed.data, org = user.organizationId;
    const before = await organizationProfile(org);
    if (d.organizationName !== undefined && d.organizationName !== before.organizationName) {
      if (user.role !== "super_admin") throw new Error("FORBIDDEN");
      await renameOrganization(org, d.organizationName);
      await companyRef(org).set({ company: { name: d.organizationName } }, { merge: true });
    }
    const rest = { ...(d.industry !== undefined ? { industry: d.industry } : {}), ...(d.companySize !== undefined ? { companySize: d.companySize } : {}), ...(d.timezone !== undefined ? { timezone: d.timezone } : {}) };
    if (Object.keys(rest).length) {
      await orgRef(org).set({ organizationId: org, ...rest, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      await companyRef(org).set(rest, { merge: true });
    }
    invalidateCompany(org);
    await adminAudit(request, user, "organization.update", { targetName: d.organizationName || before.organizationName, details: { fields: Object.keys(d), previousName: d.organizationName ? before.organizationName : undefined } });
    return NextResponse.json(await organizationProfile(org));
  } catch (e) { return errorResponse(e); }
}
