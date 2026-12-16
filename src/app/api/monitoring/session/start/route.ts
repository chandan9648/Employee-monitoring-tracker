import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { db } from "@/lib/firebase/admin";
import { requireUser } from "@/lib/monitoring/auth";
import { errorResponse } from "@/lib/monitoring/http";
import { startSchema } from "@/lib/monitoring/schemas";
import { attendanceRef, closeBreak, OPEN_STATUSES, sessionRef } from "@/lib/monitoring/sessions";
import { orgDateParts } from "@/lib/monitoring/summary";
import { toMs } from "@/lib/monitoring/members";
import { lateMinutes, minToHHMM } from "@/lib/employee/policy";
import { getEmployeeSettings, notify } from "@/lib/employee/server";
import { getCompany, notifyAdmins } from "@/lib/admin/server";
import { VERIFICATION_TTL_MINUTES, geofenceActive } from "@/lib/geo";
import { isAdminAreaRole } from "@/lib/admin/permissions";

// Starts a monitoring session and records attendance automatically (first sign-in of the day = check-in).
export async function POST(request: NextRequest) {
  try {
    const user = await requireUser(request);
    const parsed = startSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
    const [settings, company] = await Promise.all([getEmployeeSettings(user), getCompany(user.organizationId)]);
    // Office GPS verification (when an admin has switched it on) gates every new work session for staff.
    const gpsRequired = !isAdminAreaRole(user.role) && geofenceActive(company.geofence);
    const ref = sessionRef(db.collection("employee_sessions").doc().id);
    const empRef = db.collection("employees").doc(user.uid);
    const now = new Date();
    const today = orgDateParts(now);
    const attRef = attendanceRef(user, today.date);

    const result = await db.runTransaction(async tx => {
      // All reads first (Firestore transaction rule).
      const emp = await tx.get(empRef);
      const prevId = emp.data()?.currentSessionId as string | undefined;
      const prev = prevId ? await tx.get(sessionRef(prevId)) : null;
      const att = await tx.get(attRef);

      // A fresh, unused "verified" result from POST /api/employee/location is required. It was computed on the
      // server from the reported position, so the client can't claim it, and it is consumed here so it can't be reused.
      const lc = emp.data()?.locationCheck;
      if (gpsRequired) {
        const at = toMs(lc?.at);
        if (!lc || lc.status !== "verified" || lc.usedAt || !at || Date.now() - at > VERIFICATION_TTL_MINUTES * 60_000) {
          throw new Error("LOCATION_REQUIRED: Verify that you are at the office to start work.");
        }
      }

      // Close the previous session if it was left open (browser closed, crash): its last heartbeat is the best known end.
      let disconnectedAt: number | null = null;
      const p = prev?.data();
      if (prev?.exists && p && p.employeeId === user.employeeId && OPEN_STATUSES.includes(p.status)) {
        closeBreak(tx, user, prev.id, p, now);
        const endedAt = p.lastHeartbeatAt || now;
        tx.update(prev.ref, { status: "ended", logoutAt: endedAt, logoutReason: "connection_lost", updatedAt: FieldValue.serverTimestamp() });
        disconnectedAt = toMs(endedAt);
      }
      tx.set(ref, {
        organizationId: user.organizationId, employeeId: user.employeeId, uid: user.uid,
        status: "active", loginAt: FieldValue.serverTimestamp(),
        lastHeartbeatAt: FieldValue.serverTimestamp(), logoutAt: null,
        device: parsed.data.device, totalActiveSeconds: 0, totalIdleSeconds: 0, totalBreakSeconds: 0,
        ...(gpsRequired ? { locationVerification: { id: lc.id, distanceMeters: lc.distanceMeters, accuracyMeters: lc.accuracyMeters } } : {}),
        createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp()
      });
      tx.set(empRef, { currentSessionId: ref.id, organizationId: user.organizationId, employeeId: user.employeeId, ...(gpsRequired ? { locationCheck: { usedAt: FieldValue.serverTimestamp(), sessionId: ref.id } } : {}) }, { merge: true });

      const firstToday = !att.exists || !att.data()?.checkInAt;
      const late = firstToday ? lateMinutes(today.minuteOfDay, settings) : 0;
      tx.set(attRef, {
        organizationId: user.organizationId, employeeId: user.employeeId, date: today.date,
        ...(firstToday ? { checkInAt: now, lateMinutes: late, checkInDevice: parsed.data.device } : {}),
        // Signing in again reopens the day: an earlier sign-out no longer counts as early.
        sessions: FieldValue.increment(1), loggedOut: false, earlyMinutes: 0, updatedAt: FieldValue.serverTimestamp()
      }, { merge: true });
      return { disconnectedAt, firstToday, late };
    });

    const d = parsed.data.device;
    const jobs: Promise<unknown>[] = [
      notify(user, { type: "login", title: result.firstToday ? "Checked in" : "Signed in", body: `${minToHHMM(today.minuteOfDay)} on ${[d.browser, d.os].filter(Boolean).join(" / ") || "a device"}.`, link: "/me/attendance" })
    ];
    if (result.late) jobs.push(notify(user, { type: "attendance", title: "Late check-in", body: `You checked in ${result.late} min after the ${settings.shift.start} start (+${settings.shift.lateGraceMinutes} min grace).`, link: "/me/attendance" }, `late_${today.date}`));
    if (result.disconnectedAt) jobs.push(notify(user, { type: "disconnected", title: "Previous session disconnected", body: `Your last session ended without sign-out at ${new Date(result.disconnectedAt).toLocaleTimeString("en-IN", { timeZone: process.env.ORG_TIMEZONE || "Asia/Kolkata", hour: "2-digit", minute: "2-digit" })}.`, link: "/me/activity" }));
    if (!isAdminAreaRole(user.role)) {
      const name = user.name || user.email || user.employeeId, at = minToHHMM(today.minuteOfDay);
      jobs.push(notifyAdmins(user.organizationId, [
        { n: { type: "login", title: result.firstToday ? "Checked in" : "Signed in", body: `${name} at ${at} (${[d.browser, d.os].filter(Boolean).join(" / ") || "unknown device"}).`, link: "/admin/monitoring", employeeId: user.employeeId, employeeName: name } },
        ...(result.late ? [{ key: `late_${user.employeeId}_${today.date}`, n: { type: "late" as const, title: "Late arrival", body: `${name} checked in at ${at}, ${result.late} min late.`, link: "/admin/attendance", employeeId: user.employeeId, employeeName: name } }] : []),
        ...(result.disconnectedAt ? [{ n: { type: "disconnected" as const, title: "Session disconnected", body: `${name}'s previous session ended without sign-out.`, link: "/admin/monitoring", employeeId: user.employeeId, employeeName: name } }] : [])
      ]));
    }
    await Promise.all(jobs).catch(e => console.error("notification failed", e)); // never fail sign-in over a notification

    return NextResponse.json({ sessionId: ref.id, checkedIn: result.firstToday, lateMinutes: result.late }, { status: 201 });
  } catch (e) { return errorResponse(e); }
}
