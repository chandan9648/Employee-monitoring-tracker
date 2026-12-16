import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { db } from "@/lib/firebase/admin";
import { requireUser } from "@/lib/monitoring/auth";
import { errorResponse } from "@/lib/monitoring/http";
import { batchSchema } from "@/lib/monitoring/schemas";

export async function POST(request: NextRequest) {
  try {
    const user = await requireUser(request);
    const parsed = batchSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
    const data = parsed.data;
    const sessionRef = db.collection("employee_sessions").doc(data.sessionId);
    const session = await sessionRef.get();
    if (!session.exists || session.data()?.employeeId !== user.employeeId ||
        session.data()?.organizationId !== user.organizationId || session.data()?.status === "ended") {
      return NextResponse.json({ error: "Invalid session" }, { status: 403 });
    }
    const batchRef = db.collection("activity_batches").doc(
      `${data.sessionId}_${data.idempotencyKey}`.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 140)
    );
    await db.runTransaction(async tx => {
      const existing = await tx.get(batchRef);
      if (existing.exists) return;
      tx.create(batchRef, {
        organizationId: user.organizationId, employeeId: user.employeeId,
        sessionId: data.sessionId,
        intervalStart: new Date(data.intervalStartMs),
        intervalEnd: new Date(data.intervalEndMs),
        ...data.counters,
        activeSeconds: data.activeSeconds, idleSeconds: data.idleSeconds,
        visibility: data.visibility, module: data.module,
        createdAt: FieldValue.serverTimestamp()
      });
      tx.update(sessionRef, {
        lastHeartbeatAt: FieldValue.serverTimestamp(),
        status: data.visibility === "hidden" ? "idle" : (data.idleSeconds >= 1 ? "idle" : "active"),
        updatedAt: FieldValue.serverTimestamp()
      });
    });
    return NextResponse.json({ ok: true });
  } catch (e) { return errorResponse(e); }
}
