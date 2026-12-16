import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { db } from "@/lib/firebase/admin";
import { requireUser } from "@/lib/monitoring/auth";
import { errorResponse } from "@/lib/monitoring/http";
import { breakSchema } from "@/lib/monitoring/schemas";
import { closeBreak, ownSession, sessionRef } from "@/lib/monitoring/sessions";

// Starts or ends a break on the caller's open session. Break time is measured on the server.
export async function POST(request: NextRequest) {
  try {
    const user = await requireUser(request);
    const parsed = breakSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
    const { sessionId, action } = parsed.data;
    const result = await db.runTransaction(async tx => {
      const own = await ownSession(user, sessionId, tx);
      if (!own) return { status: 404, error: "Session not found" };
      const s = own.data, now = new Date();
      if (s.status === "ended") return { status: 409, error: "Session ended" };
      if (action === "start") {
        if (s.status === "on_break") return { status: 200, breakStartedAt: s.breakStartedAt?.toMillis?.() ?? now.getTime() };
        const breakRef = db.collection("employee_breaks").doc();
        tx.set(breakRef, { organizationId: user.organizationId, employeeId: user.employeeId, sessionId, startAt: now, endAt: null, durationSeconds: null });
        tx.update(sessionRef(sessionId), { status: "on_break", breakStartedAt: now, currentBreakId: breakRef.id, lastHeartbeatAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
        return { status: 200, breakStartedAt: now.getTime() };
      }
      const seconds = closeBreak(tx, user, sessionId, s, now);
      if (s.status === "on_break") tx.update(sessionRef(sessionId), { status: "active", lastHeartbeatAt: FieldValue.serverTimestamp() });
      return { status: 200, breakSeconds: seconds };
    });
    const { status, ...body } = result;
    return NextResponse.json(status === 200 ? { ok: true, ...body } : body, { status });
  } catch (e) { return errorResponse(e); }
}
