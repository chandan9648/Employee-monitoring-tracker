import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { db } from "@/lib/firebase/admin";
import { requireUser } from "@/lib/monitoring/auth";
import { errorResponse } from "@/lib/monitoring/http";
import { endSchema } from "@/lib/monitoring/schemas";
import { closeBreak, ownSession, recordCheckOut, sessionRef } from "@/lib/monitoring/sessions";
import { getEmployeeSettings } from "@/lib/employee/server";
import { notifyAdmins } from "@/lib/admin/server";
import { isAdminAreaRole } from "@/lib/admin/permissions";

export async function POST(request: NextRequest) {
  try {
    const user = await requireUser(request);
    const parsed = endSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
    const settings = await getEmployeeSettings(user);
    const id = parsed.data.sessionId;
    const found = await db.runTransaction(async tx => {
      const own = await ownSession(user, id, tx);
      if (!own) return false;
      if (own.data.status === "ended") return "already"; // repeated sign-out: nothing to record again
      const now = new Date();
      closeBreak(tx, user, id, own.data, now);
      tx.update(sessionRef(id), { status: "ended", logoutAt: now, logoutReason: parsed.data.reason, updatedAt: FieldValue.serverTimestamp() });
      tx.set(db.collection("employees").doc(user.uid), { currentSessionId: null }, { merge: true });
      recordCheckOut(tx, user, now, settings);
      return true;
    });
    if (!found) return NextResponse.json({ error: "Session not found" }, { status: 404 });
    if (found === true && !isAdminAreaRole(user.role)) {
      const name = user.name || user.email || user.employeeId;
      await notifyAdmins(user.organizationId, [{ n: { type: "logout", title: parsed.data.reason === "idle_timeout" ? "Session timed out" : "Signed out", body: `${name} ${parsed.data.reason === "idle_timeout" ? "was signed out after inactivity" : "signed out"}.`, link: "/admin/monitoring", employeeId: user.employeeId, employeeName: name } }]);
    }
    return NextResponse.json({ ok: true });
  } catch (e) { return errorResponse(e); }
}
