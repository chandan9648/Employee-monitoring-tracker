import { NextRequest, NextResponse } from "next/server";
import { errorResponse } from "@/lib/monitoring/http";
import { adminAudit, requireAdminPerm } from "@/lib/admin/server";
import { zodError } from "@/lib/admin/schemas";
import { inviteCreateSchema } from "@/lib/organization/schemas";
import { canInviteRole } from "@/lib/organization/core";
import { createInvite, listInvites } from "@/lib/organization/server";
import { emailConfigured } from "@/lib/email";

// Invitations of the caller's organization (organizations/{organizationId}/invitations). Secrets are never returned here.
export async function GET(request: NextRequest) {
  try {
    const { user } = await requireAdminPerm(request, ["employees.view", "employees.create"], { billingExempt: true });
    return NextResponse.json({ items: await listInvites(user.organizationId), emailConfigured: emailConfigured() });
  } catch (e) { return errorResponse(e); }
}

/** Invites someone with a role the caller may assign. The link is returned once so it can be shared if email is off. */
export async function POST(request: NextRequest) {
  try {
    const { user } = await requireAdminPerm(request, "employees.create", { bucket: "sensitive", billingExempt: true });
    const parsed = inviteCreateSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: zodError(parsed.error) }, { status: 400 });
    const d = parsed.data;
    if (!canInviteRole(user.role, d.role)) {
      await adminAudit(request, user, "invitation.create", { targetName: d.email, result: "denied", details: { role: d.role } });
      return NextResponse.json({ error: `You can't invite a ${d.role.replace("_", " ")}.` }, { status: 403 });
    }
    const r = await createInvite(user, d, request.nextUrl.origin);
    await adminAudit(request, user, "invitation.create", { targetName: d.email, details: { role: d.role, department: d.department, inviteId: r.id, emailed: r.emailed } });
    return NextResponse.json(r, { status: 201 });
  } catch (e) { return errorResponse(e); }
}
