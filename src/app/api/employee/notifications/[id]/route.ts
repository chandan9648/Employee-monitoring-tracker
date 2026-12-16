import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/firebase/admin";
import { requireEmployee } from "@/lib/monitoring/auth";
import { errorResponse } from "@/lib/monitoring/http";
import { notificationPatchSchema, zodMessage } from "@/lib/employee/schemas";

// Marks one of the caller's notifications read or unread.
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireEmployee(request);
    const { id } = await params;
    const parsed = notificationPatchSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 });
    const ref = db.collection("notifications").doc(id);
    const snap = await ref.get();
    const n = snap.data();
    if (!snap.exists || !n || n.organizationId !== user.organizationId || n.employeeId !== user.employeeId) {
      return NextResponse.json({ error: "Notification not found" }, { status: 404 });
    }
    await ref.update({ read: parsed.data.read, readAt: parsed.data.read ? new Date() : null });
    return NextResponse.json({ ok: true });
  } catch (e) { return errorResponse(e); }
}
