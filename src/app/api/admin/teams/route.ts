import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { errorResponse } from "@/lib/monitoring/http";
import { adminAudit, requireAdminPerm } from "@/lib/admin/server";
import { zodError } from "@/lib/admin/schemas";
import { teamSchema } from "@/lib/organization/schemas";
import { listTeams, teamsCol, validateTeamPeople } from "@/lib/organization/server";

// Teams of the caller's organization (organizations/{organizationId}/teams). A team has leads (Manager/Tech) who get
// a team view in their panel, and members. Managed with departments.manage.
export async function GET(request: NextRequest) {
  try {
    const { user } = await requireAdminPerm(request, ["departments.manage", "employees.view"]);
    return NextResponse.json({ items: await listTeams(user.organizationId) });
  } catch (e) { return errorResponse(e); }
}

export async function POST(request: NextRequest) {
  try {
    const { user } = await requireAdminPerm(request, "departments.manage");
    const parsed = teamSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: zodError(parsed.error) }, { status: 400 });
    const d = { ...parsed.data, leadUids: [...new Set(parsed.data.leadUids)], memberUids: [...new Set(parsed.data.memberUids)] };
    await validateTeamPeople(user.organizationId, d.leadUids, d.memberUids);
    const ref = await teamsCol(user.organizationId).add({ organizationId: user.organizationId, ...d, createdBy: user.uid, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
    await adminAudit(request, user, "team.create", { targetName: d.name, details: { id: ref.id, leads: d.leadUids.length, members: d.memberUids.length } });
    return NextResponse.json({ ok: true, id: ref.id }, { status: 201 });
  } catch (e) { return errorResponse(e); }
}
