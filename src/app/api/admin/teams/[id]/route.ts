import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { errorResponse } from "@/lib/monitoring/http";
import { adminAudit, requireAdminPerm } from "@/lib/admin/server";
import { zodError } from "@/lib/admin/schemas";
import { teamPatchSchema } from "@/lib/organization/schemas";
import { teamsCol, validateTeamPeople } from "@/lib/organization/server";

type Ctx = { params: Promise<{ id: string }> };
async function load(org: string, id: string) {
  if (!/^[A-Za-z0-9]{1,64}$/.test(id)) throw new Error("NOT_FOUND");
  const ref = teamsCol(org).doc(id);
  const snap = await ref.get();
  if (!snap.exists) throw new Error("NOT_FOUND");
  return { ref, x: snap.data()! };
}

export async function PATCH(request: NextRequest, { params }: Ctx) {
  try {
    const { user } = await requireAdminPerm(request, "departments.manage");
    const { ref, x } = await load(user.organizationId, (await params).id);
    const parsed = teamPatchSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: zodError(parsed.error) }, { status: 400 });
    const d = parsed.data;
    const leadUids = d.leadUids ? [...new Set(d.leadUids)] : (x.leadUids || []);
    const memberUids = d.memberUids ? [...new Set(d.memberUids)] : (x.memberUids || []);
    if (d.leadUids || d.memberUids) await validateTeamPeople(user.organizationId, d.leadUids ? leadUids : [], d.memberUids ? memberUids : []);
    await ref.update({ ...d, ...(d.leadUids ? { leadUids } : {}), ...(d.memberUids ? { memberUids } : {}), updatedAt: FieldValue.serverTimestamp() });
    await adminAudit(request, user, "team.update", { targetName: d.name || x.name, details: { id: ref.id, fields: Object.keys(d) } });
    return NextResponse.json({ ok: true });
  } catch (e) { return errorResponse(e); }
}

/** Removes the team grouping only; people, tasks and attendance are untouched. */
export async function DELETE(request: NextRequest, { params }: Ctx) {
  try {
    const { user } = await requireAdminPerm(request, "departments.manage");
    const { ref, x } = await load(user.organizationId, (await params).id);
    await ref.delete();
    await adminAudit(request, user, "team.delete", { targetName: x.name, details: { id: ref.id } });
    return NextResponse.json({ ok: true });
  } catch (e) { return errorResponse(e); }
}
