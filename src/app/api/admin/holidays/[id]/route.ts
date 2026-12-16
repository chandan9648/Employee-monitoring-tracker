import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/firebase/admin";
import { errorResponse } from "@/lib/monitoring/http";
import { invalidateSettings } from "@/lib/employee/server";
import { adminAudit, requireAdminPerm } from "@/lib/admin/server";

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requireAdminPerm(request, "settings.manage");
    const { id } = await params;
    const ref = db.collection("holidays").doc(id);
    const h = (await ref.get()).data();
    if (!h || h.organizationId !== user.organizationId) throw new Error("NOT_FOUND");
    await ref.delete();
    invalidateSettings(user.organizationId);
    await adminAudit(request, user, "settings.holiday_remove", { targetName: `${h.date} ${h.name}` });
    return NextResponse.json({ ok: true });
  } catch (e) { return errorResponse(e); }
}
