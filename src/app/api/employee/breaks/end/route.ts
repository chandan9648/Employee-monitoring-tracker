import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { db } from "@/lib/firebase/admin";
import { requireEmployee } from "@/lib/monitoring/auth";
import { rateLimitUser } from "@/lib/monitoring/rate-limit";
import { errorResponse } from "@/lib/monitoring/http";
import { closeBreak, ownSession, sessionRef } from "@/lib/monitoring/sessions";
import { getEmployeeSettings } from "@/lib/employee/server";
import { notifyAdmins } from "@/lib/admin/server";

// Ends the caller's current break. Duration is measured on the server.
export async function POST(request: NextRequest) {
  try {
    const user = await requireEmployee(request);
    rateLimitUser(user.uid, "employeeWrite");
    const empRef = db.collection("employees").doc(user.uid);
    const r = await db.runTransaction(async tx => {
      const sessionId = (await tx.get(empRef)).data()?.currentSessionId as string | undefined;
      const own = sessionId ? await ownSession(user, sessionId, tx) : null;
      if (!own || own.data.status !== "on_break") return { status: 409, error: "You're not on a break." };
      const seconds = closeBreak(tx, user, sessionId!, own.data, new Date());
      tx.update(sessionRef(sessionId!), { status: "active", lastHeartbeatAt: FieldValue.serverTimestamp() });
      return { status: 200, seconds, type: String(own.data.currentBreakType || "personal") };
    });
    if (r.status !== 200) return NextResponse.json({ error: r.error }, { status: r.status });
    const limit = (await getEmployeeSettings(user)).breakLimits[r.type as "lunch" | "tea" | "personal"];
    if (limit && (r.seconds || 0) > limit * 60) {
      await notifyAdmins(user.organizationId, [{ n: { type: "breakExceeded", title: "Break limit exceeded", body: `${user.name || user.email || user.employeeId} took a ${Math.round((r.seconds || 0) / 60)} min ${r.type} break (limit ${limit} min).`, link: "/admin/breaks", employeeId: user.employeeId, employeeName: user.name || user.email || user.employeeId } }]);
    }
    return NextResponse.json({ ok: true, breakSeconds: r.seconds, type: r.type });
  } catch (e) { return errorResponse(e); }
}
