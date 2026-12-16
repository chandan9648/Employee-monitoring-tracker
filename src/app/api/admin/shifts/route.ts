import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { db } from "@/lib/firebase/admin";
import { errorResponse } from "@/lib/monitoring/http";
import { getSettings, getShifts, invalidateSettings } from "@/lib/employee/server";
import { shiftSchema, zodError } from "@/lib/admin/schemas";
import { adminAudit, directory, requireAdminPerm } from "@/lib/admin/server";

// Named shifts (late/early rules use an employee's shift; without one the company hours apply).
export async function GET(request: NextRequest) {
  try {
    const { user } = await requireAdminPerm(request, ["settings.manage", "employees.view"]);
    const [shifts, dir, settings] = await Promise.all([getShifts(user.organizationId), directory(user.organizationId), getSettings(user.organizationId)]);
    return NextResponse.json({ items: shifts.map(s => ({ ...s, employees: dir.filter(e => e.shiftId === s.id).length })), defaultShift: settings.shift });
  } catch (e) { return errorResponse(e); }
}
export async function POST(request: NextRequest) {
  try {
    const { user } = await requireAdminPerm(request, "settings.manage");
    const parsed = shiftSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: zodError(parsed.error) }, { status: 400 });
    const ref = await db.collection("shifts").add({ organizationId: user.organizationId, ...parsed.data, createdAt: FieldValue.serverTimestamp() });
    invalidateSettings(user.organizationId);
    await adminAudit(request, user, "settings.shift_create", { targetName: parsed.data.name, details: parsed.data });
    return NextResponse.json({ ok: true, id: ref.id }, { status: 201 });
  } catch (e) { return errorResponse(e); }
}
