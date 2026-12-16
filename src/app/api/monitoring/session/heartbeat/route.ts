import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { db } from "@/lib/firebase/admin";
import { requireUser } from "@/lib/monitoring/auth";
import { errorResponse } from "@/lib/monitoring/http";
import { heartbeatSchema } from "@/lib/monitoring/schemas";

export async function POST(request: NextRequest) {
  try {
    const user = await requireUser(request);
    const parsed = heartbeatSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
    const ref = db.collection("employee_sessions").doc(parsed.data.sessionId);
    const snap = await ref.get();
    if (!snap.exists || snap.data()?.employeeId !== user.employeeId ||
        snap.data()?.organizationId !== user.organizationId) {
      return NextResponse.json({ error: "Session not found" }, { status: 404 });
    }
    if (snap.data()?.status === "ended") return NextResponse.json({ error: "Session ended" }, { status: 409 });
    await ref.update({
      lastHeartbeatAt: FieldValue.serverTimestamp(),
      lastVisibility: parsed.data.visibility,
      status: "active",
      updatedAt: FieldValue.serverTimestamp()
    });
    return NextResponse.json({ ok: true });
  } catch (e) { return errorResponse(e); }
}
