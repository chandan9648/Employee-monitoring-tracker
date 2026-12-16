import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { db } from "@/lib/firebase/admin";
import { requireUser } from "@/lib/monitoring/auth";
import { errorResponse } from "@/lib/monitoring/http";
import { startSchema } from "@/lib/monitoring/schemas";

export async function POST(request: NextRequest) {
  try {
    const user = await requireUser(request);
    const parsed = startSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
    const ref = db.collection("employee_sessions").doc();
    await ref.set({
      organizationId: user.organizationId, employeeId: user.employeeId, uid: user.uid,
      status: "active", loginAt: FieldValue.serverTimestamp(),
      lastHeartbeatAt: FieldValue.serverTimestamp(), logoutAt: null,
      device: parsed.data.device, totalActiveSeconds: 0, totalIdleSeconds: 0,
      createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp()
    });
    return NextResponse.json({ sessionId: ref.id }, { status: 201 });
  } catch (e) { return errorResponse(e); }
}
