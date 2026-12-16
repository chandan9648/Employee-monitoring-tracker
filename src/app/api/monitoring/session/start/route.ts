import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { db } from "@/lib/firebase/admin";
import { requireUser } from "@/lib/monitoring/auth";
import { errorResponse } from "@/lib/monitoring/http";
import { startSchema } from "@/lib/monitoring/schemas";
import { closeBreak, OPEN_STATUSES, sessionRef } from "@/lib/monitoring/sessions";

export async function POST(request: NextRequest) {
  try {
    const user = await requireUser(request);
    const parsed = startSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
    const ref = sessionRef(db.collection("employee_sessions").doc().id);
    const empRef = db.collection("employees").doc(user.uid);
    const now = new Date();
    await db.runTransaction(async tx => {
      // Close the previous session if it was left open (browser closed, crash): its last heartbeat is the best known end.
      const emp = await tx.get(empRef);
      const prevId = emp.data()?.currentSessionId as string | undefined;
      const prev = prevId ? await tx.get(sessionRef(prevId)) : null;
      const p = prev?.data();
      if (prev?.exists && p && p.employeeId === user.employeeId && OPEN_STATUSES.includes(p.status)) {
        closeBreak(tx, user, prev.id, p, now);
        tx.update(prev.ref, { status: "ended", logoutAt: p.lastHeartbeatAt || now, logoutReason: "connection_lost", updatedAt: FieldValue.serverTimestamp() });
      }
      tx.set(ref, {
        organizationId: user.organizationId, employeeId: user.employeeId, uid: user.uid,
        status: "active", loginAt: FieldValue.serverTimestamp(),
        lastHeartbeatAt: FieldValue.serverTimestamp(), logoutAt: null,
        device: parsed.data.device, totalActiveSeconds: 0, totalIdleSeconds: 0, totalBreakSeconds: 0,
        createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp()
      });
      tx.set(empRef, { currentSessionId: ref.id, organizationId: user.organizationId, employeeId: user.employeeId }, { merge: true });
    });
    return NextResponse.json({ sessionId: ref.id }, { status: 201 });
  } catch (e) { return errorResponse(e); }
}
