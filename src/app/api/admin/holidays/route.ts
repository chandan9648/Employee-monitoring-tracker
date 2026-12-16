import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { db } from "@/lib/firebase/admin";
import { errorResponse } from "@/lib/monitoring/http";
import { invalidateSettings } from "@/lib/employee/server";
import { holidaySchema, zodError } from "@/lib/admin/schemas";
import { adminAudit, requireAdminPerm } from "@/lib/admin/server";

// Holiday calendar. Holidays don't count as working days (attendance, leave days, absences).
export async function GET(request: NextRequest) {
  try {
    const { user } = await requireAdminPerm(request, ["settings.manage", "leave.view", "attendance.view"]);
    const snap = await db.collection("holidays").where("organizationId", "==", user.organizationId).get();
    return NextResponse.json({ items: snap.docs.map(d => ({ id: d.id, date: d.data().date as string, name: d.data().name as string, optional: !!d.data().optional })).sort((a, b) => a.date.localeCompare(b.date)) });
  } catch (e) { return errorResponse(e); }
}
export async function POST(request: NextRequest) {
  try {
    const { user } = await requireAdminPerm(request, "settings.manage");
    const parsed = holidaySchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: zodError(parsed.error) }, { status: 400 });
    const id = `${user.organizationId}_${parsed.data.date}`.replace(/[^a-zA-Z0-9_-]/g, "_");
    const ref = db.collection("holidays").doc(id);
    if ((await ref.get()).exists) throw new Error("CONFLICT: There is already a holiday on that date");
    await ref.set({ organizationId: user.organizationId, ...parsed.data, createdBy: user.uid, createdAt: FieldValue.serverTimestamp() });
    invalidateSettings(user.organizationId);
    await adminAudit(request, user, "settings.holiday_add", { targetName: `${parsed.data.date} ${parsed.data.name}` });
    return NextResponse.json({ ok: true, id }, { status: 201 });
  } catch (e) { return errorResponse(e); }
}
