import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { db } from "@/lib/firebase/admin";
import { requireEmployee } from "@/lib/monitoring/auth";
import { rateLimitUser } from "@/lib/monitoring/rate-limit";
import { errorResponse } from "@/lib/monitoring/http";
import { num } from "@/lib/monitoring/members";
import { ownSession, sessionRef } from "@/lib/monitoring/sessions";
import { orgDateParts, summaryId } from "@/lib/monitoring/summary";
import { breakStartSchema, zodMessage } from "@/lib/employee/schemas";
import { getEmployeeSettings } from "@/lib/employee/server";

// Starts a typed break on the caller's current session (looked up server-side, never taken from the client).
export async function POST(request: NextRequest) {
  try {
    const user = await requireEmployee(request);
    rateLimitUser(user.uid, "employeeWrite");
    const parsed = breakStartSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 });
    const { type } = parsed.data;
    const settings = await getEmployeeSettings(user);
    const now = new Date();
    const today = orgDateParts(now).date;
    const empRef = db.collection("employees").doc(user.uid);
    const sumRef = db.collection("activity_summaries").doc(summaryId(user.organizationId, user.employeeId, today));

    const r = await db.runTransaction(async tx => {
      const sessionId = (await tx.get(empRef)).data()?.currentSessionId as string | undefined;
      if (!sessionId) return { status: 409, error: "No active session. Refresh the page to start one." };
      const own = await ownSession(user, sessionId, tx);
      const sum = (await tx.get(sumRef)).data() || {};
      if (!own || own.data.status === "ended") return { status: 409, error: "Your session has ended. Refresh the page." };
      if (own.data.status === "on_break") return { status: 409, error: "You're already on a break." };
      const breakRef = db.collection("employee_breaks").doc();
      tx.set(breakRef, { organizationId: user.organizationId, employeeId: user.employeeId, sessionId, type, startAt: now, endAt: null, durationSeconds: null, date: today });
      tx.update(sessionRef(sessionId), { status: "on_break", breakStartedAt: now, currentBreakId: breakRef.id, currentBreakType: type, lastHeartbeatAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
      return { status: 200, breakId: breakRef.id, usedTodaySeconds: num(sum.breakSeconds), usedTypeSeconds: num(sum.breakByType?.[type]) };
    });
    if (r.status !== 200) return NextResponse.json({ error: r.error }, { status: r.status });
    // Limits are advisory: a break is never refused; the client reminds when a limit is reached.
    return NextResponse.json({ ok: true, type, breakStartedAt: now.getTime(), limitMinutes: settings.breakLimits[type], dailyLimitMinutes: settings.breakLimits.dailyTotal, usedTodaySeconds: r.usedTodaySeconds, usedTypeSeconds: r.usedTypeSeconds });
  } catch (e) { return errorResponse(e); }
}
