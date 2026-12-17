import { NextRequest, NextResponse } from "next/server";
import { errorResponse } from "@/lib/monitoring/http";
import { adminAudit, requireAdminPerm } from "@/lib/admin/server";
import { INVITE_ID_RE } from "@/lib/organization/core";
import { resendInvite, revokeInvite } from "@/lib/organization/server";

type Ctx = { params: Promise<{ id: string }> };
const checkId = (id: string) => { if (!INVITE_ID_RE.test(id)) throw new Error("NOT_FOUND"); return id; };

/** Resend: issues a new link (the previous one stops working) and a fresh 7-day expiry. */
export async function POST(request: NextRequest, { params }: Ctx) {
  try {
    const { user } = await requireAdminPerm(request, "employees.create", { bucket: "sensitive", billingExempt: true });
    const id = checkId((await params).id);
    const r = await resendInvite(user, id, request.nextUrl.origin);
    await adminAudit(request, user, "invitation.resend", { targetName: r.email, details: { inviteId: id, emailed: r.emailed } });
    return NextResponse.json(r);
  } catch (e) { return errorResponse(e); }
}

export async function DELETE(request: NextRequest, { params }: Ctx) {
  try {
    const { user } = await requireAdminPerm(request, "employees.create", { billingExempt: true });
    const id = checkId((await params).id);
    const x = await revokeInvite(user, id);
    await adminAudit(request, user, "invitation.revoke", { targetName: x.email, details: { inviteId: id, role: x.role } });
    return NextResponse.json({ ok: true });
  } catch (e) { return errorResponse(e); }
}
