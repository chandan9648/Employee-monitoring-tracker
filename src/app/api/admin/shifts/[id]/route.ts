import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/firebase/admin";
import { errorResponse } from "@/lib/monitoring/http";
import { invalidateSettings } from "@/lib/employee/server";
import { shiftSchema, zodError } from "@/lib/admin/schemas";
import { adminAudit, directory, requireAdminPerm } from "@/lib/admin/server";

type Params = { params: Promise<{ id: string }> };
async function shiftRef(org: string, id: string) {
  const ref = db.collection("shifts").doc(id);
  const s = (await ref.get()).data();
  if (!s || s.organizationId !== org) throw new Error("NOT_FOUND");
  return { ref, s };
}
export async function PATCH(request: NextRequest, { params }: Params) {
  try {
    const { user } = await requireAdminPerm(request, "settings.manage");
    const { id } = await params;
    const parsed = shiftSchema.partial().safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: zodError(parsed.error) }, { status: 400 });
    const { ref, s } = await shiftRef(user.organizationId, id);
    await ref.update(parsed.data);
    invalidateSettings(user.organizationId);
    await adminAudit(request, user, "settings.shift_update", { targetName: s.name, details: parsed.data });
    return NextResponse.json({ ok: true });
  } catch (e) { return errorResponse(e); }
}
// Only unused shifts can be deleted.
export async function DELETE(request: NextRequest, { params }: Params) {
  try {
    const { user } = await requireAdminPerm(request, "settings.manage");
    const { id } = await params;
    const { ref, s } = await shiftRef(user.organizationId, id);
    const n = (await directory(user.organizationId)).filter(e => e.shiftId === id).length;
    if (n) throw new Error(`CONFLICT: ${n} employee(s) use this shift. Move them to another shift first`);
    await ref.delete();
    invalidateSettings(user.organizationId);
    await adminAudit(request, user, "settings.shift_delete", { targetName: s.name });
    return NextResponse.json({ ok: true });
  } catch (e) { return errorResponse(e); }
}
