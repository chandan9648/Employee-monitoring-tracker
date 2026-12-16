import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { db } from "@/lib/firebase/admin";
import { requireEmployee } from "@/lib/monitoring/auth";
import { rateLimitUser } from "@/lib/monitoring/rate-limit";
import { errorResponse } from "@/lib/monitoring/http";
import { orgDateParts } from "@/lib/monitoring/summary";
import { addDays } from "@/lib/employee/policy";
import { correctionSchema, zodMessage } from "@/lib/employee/schemas";
import { audit, notify } from "@/lib/employee/server";
import { notifyAdmins } from "@/lib/admin/server";

// Requests a correction to a past day's attendance. HR/admin review it; nothing changes until then.
export async function POST(request: NextRequest) {
  try {
    const user = await requireEmployee(request);
    rateLimitUser(user.uid, "employeeWrite");
    const parsed = correctionSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 });
    const { date, checkIn, checkOut, reason } = parsed.data;
    const today = orgDateParts(new Date()).date;
    if (date > today) return NextResponse.json({ error: "You can't correct a future date." }, { status: 400 });
    if (date < addDays(today, -60)) return NextResponse.json({ error: "Corrections are only accepted for the last 60 days." }, { status: 400 });
    // One open request per day keeps review simple.
    const id = `${user.organizationId}_${user.employeeId}_${date}`.replace(/[^a-zA-Z0-9_-]/g, "_");
    const ref = db.collection("attendance_corrections").doc(id);
    const existing = await ref.get();
    if (existing.exists && existing.data()?.status === "pending") return NextResponse.json({ error: "You already have a pending correction for this date." }, { status: 409 });
    await ref.set({
      organizationId: user.organizationId, employeeId: user.employeeId, uid: user.uid, employeeName: user.name || user.email || user.employeeId, date,
      checkIn: checkIn || null, checkOut: checkOut || null, reason, status: "pending",
      createdAt: FieldValue.serverTimestamp(), reviewedAt: null, reviewedBy: null, reviewNote: null
    });
    await Promise.all([
      audit(user, "attendance.correction_request", { date }),
      notify(user, { type: "attendance", title: "Correction request sent", body: `Your attendance correction for ${date} is waiting for review.`, link: "/me/attendance" })
    ]);
    await notifyAdmins(user.organizationId, [{ n: { type: "correctionRequest", title: "Attendance correction request", body: `${user.name || user.email || user.employeeId} asked to correct ${date}.`, link: "/admin/attendance?tab=corrections", employeeId: user.employeeId, employeeName: user.name || user.email || user.employeeId } }]);
    return NextResponse.json({ ok: true, id }, { status: 201 });
  } catch (e) { return errorResponse(e); }
}
