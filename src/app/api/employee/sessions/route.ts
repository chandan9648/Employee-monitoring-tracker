import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminAuth, db } from "@/lib/firebase/admin";
import { requireEmployee } from "@/lib/monitoring/auth";
import { rateLimitUser } from "@/lib/monitoring/rate-limit";
import { errorResponse } from "@/lib/monitoring/http";
import { activityReport, resolveRange } from "@/lib/monitoring/detail";
import { toMs } from "@/lib/monitoring/members";
import { OPEN_STATUSES, closeBreak, recordCheckOut, sessionRef } from "@/lib/monitoring/sessions";
import { audit, getEmployeeSettings } from "@/lib/employee/server";
import { notifyAdmins } from "@/lib/admin/server";

const openSessions = (user: { organizationId: string; employeeId: string }) =>
  db.collection("employee_sessions").where("organizationId", "==", user.organizationId).where("employeeId", "==", user.employeeId).where("status", "in", OPEN_STATUSES).get();

// Session history for a range, plus the devices currently signed in.
export async function GET(request: NextRequest) {
  try {
    const user = await requireEmployee(request);
    const days = resolveRange(new URL(request.url).searchParams);
    const [report, open, emp] = await Promise.all([activityReport(user.organizationId, user.employeeId, days), openSessions(user), db.collection("employees").doc(user.uid).get()]);
    const current = emp.data()?.currentSessionId as string | undefined;
    const devices = open.docs.map(d => {
      const s = d.data();
      return { id: d.id, current: d.id === current, status: s.status, device: s.device || null, loginAt: toMs(s.loginAt), lastSeenAt: toMs(s.lastHeartbeatAt) };
    }).sort((a, b) => (b.lastSeenAt || 0) - (a.lastSeenAt || 0));
    return NextResponse.json({ sessions: report.sessions, sessionsError: report.sessionsError, devices });
  } catch (e) { return errorResponse(e); }
}

// Log out from all devices: ends every open session and revokes all refresh tokens.
export async function DELETE(request: NextRequest) {
  try {
    const user = await requireEmployee(request);
    rateLimitUser(user.uid, "employeeWrite");
    const settings = await getEmployeeSettings(user);
    const open = await openSessions(user);
    const now = new Date();
    for (const d of open.docs) {
      await db.runTransaction(async tx => {
        const snap = await tx.get(sessionRef(d.id));
        const s = snap.data();
        if (!s || !OPEN_STATUSES.includes(s.status)) return;
        closeBreak(tx, user, d.id, s, now);
        tx.update(sessionRef(d.id), { status: "ended", logoutAt: now, logoutReason: "logout_all_devices", updatedAt: FieldValue.serverTimestamp() });
      });
    }
    await db.runTransaction(async tx => {
      recordCheckOut(tx, user, now, settings);
      tx.set(db.collection("employees").doc(user.uid), { currentSessionId: null }, { merge: true });
    });
    await adminAuth.revokeRefreshTokens(user.uid);
    await audit(user, "auth.logout_all_devices", { sessionsEnded: open.size });
    await notifyAdmins(user.organizationId, [{ n: { type: "security", title: "Logged out of all devices", body: `${user.name || user.email || user.employeeId} ended ${open.size} session(s) and revoked all sign-ins.`, link: "/admin/audit", employeeId: user.employeeId, employeeName: user.name || user.email || user.employeeId } }]);
    return NextResponse.json({ ok: true, sessionsEnded: open.size });
  } catch (e) { return errorResponse(e); }
}
