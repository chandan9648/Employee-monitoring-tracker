import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { db } from "@/lib/firebase/admin";
import { requireUser } from "@/lib/monitoring/auth";
import { errorResponse } from "@/lib/monitoring/http";
import { batchSchema } from "@/lib/monitoring/schemas";
import { orgDateParts, summaryId } from "@/lib/monitoring/summary";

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
    // Bucket by server time, not the client clock, so a wrong PC clock can't move activity to another day.
    const now = new Date();
    const { date, hour } = orgDateParts(now);
    const summaryRef = db.collection("activity_summaries").doc(summaryId(user.organizationId, user.employeeId, date));
    const clicks = data.counters.leftClicks + data.counters.rightClicks + data.counters.doubleClicks;
    const hidden = data.visibility === "hidden" ? data.activeSeconds + data.idleSeconds : 0;
    await db.runTransaction(async tx => {
      const existing = await tx.get(batchRef);
      if (existing.exists) return;
      const summary = await tx.get(summaryRef);
      const inc = FieldValue.increment;
      tx.set(summaryRef, {
        organizationId: user.organizationId, employeeId: user.employeeId, date,
        ...(summary.exists ? {} : { firstActivityAt: now }),
        lastActivityAt: now,
        activeSeconds: inc(data.activeSeconds), idleSeconds: inc(data.idleSeconds), hiddenSeconds: inc(hidden),
        leftClicks: inc(data.counters.leftClicks), rightClicks: inc(data.counters.rightClicks),
        doubleClicks: inc(data.counters.doubleClicks), keyboardInteractions: inc(data.counters.keyboardInteractions),
        scrollEvents: inc(data.counters.scrollEvents), batches: inc(1),
        hours: { [hour]: { active: inc(data.activeSeconds), idle: inc(data.idleSeconds), clicks: inc(clicks), keys: inc(data.counters.keyboardInteractions) } },
        modules: { [(data.module || "crm").replace(/[^a-zA-Z0-9_-]/g, "_")]: inc(data.activeSeconds) },
        sessions: FieldValue.arrayUnion(data.sessionId),
        updatedAt: FieldValue.serverTimestamp()
      }, { merge: true });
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
        status: session.data()?.status === "on_break" ? "on_break" : data.visibility === "hidden" ? "idle" : (data.idleSeconds >= 5 ? "idle" : "active"),
        totalActiveSeconds: FieldValue.increment(data.activeSeconds),
        totalIdleSeconds: FieldValue.increment(data.idleSeconds),
        totalClicks: FieldValue.increment(data.counters.leftClicks + data.counters.rightClicks + data.counters.doubleClicks),
        totalKeyboardInteractions: FieldValue.increment(data.counters.keyboardInteractions),
        totalScrollEvents: FieldValue.increment(data.counters.scrollEvents),
        currentModule: (data.module || "crm").slice(0, 60), lastVisibility: data.visibility,
        updatedAt: FieldValue.serverTimestamp()
      });
    });
    return NextResponse.json({ ok: true });
  } catch (e) { return errorResponse(e); }
}
