import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { FieldValue } from "firebase-admin/firestore";
import { db } from "@/lib/firebase/admin";
import { errorResponse } from "@/lib/monitoring/http";
import { getSettings, getShifts, notify, withShift } from "@/lib/employee/server";
import { decisionSchema, zodError } from "@/lib/admin/schemas";
import { adminAudit, directory, requireAdminPerm } from "@/lib/admin/server";
import { applyAttendanceChange } from "@/lib/admin/attendance";

const bodySchema = decisionSchema.extend({ markAs: z.enum(["present", "half_day"]).nullable().optional() });

/**
 * Approves or rejects a pending correction. Approval applies the requested times (and optionally marks the day
 * present / half day) to the attendance record in the same transaction. The employee is notified.
 */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requireAdminPerm(request, "attendance.approve");
    const { id } = await params;
    const parsed = bodySchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: zodError(parsed.error) }, { status: 400 });
    const { status, note, markAs } = parsed.data;
    if (status === "rejected" && note.length < 3) throw new Error("BAD_REQUEST: Give a reason for rejecting");
    const org = user.organizationId;
    const ref = db.collection("attendance_corrections").doc(id);
    const pre = (await ref.get()).data();
    if (!pre || pre.organizationId !== org) throw new Error("NOT_FOUND");
    const emp = (await directory(org)).find(e => e.employeeId === pre.employeeId);
    if (emp && emp.uid === user.uid) throw new Error("FORBIDDEN"); // nobody approves their own correction
    const settings = withShift(await getSettings(org), (await getShifts(org)).find(s => s.id === emp?.shiftId));
    await db.runTransaction(async tx => {
      const c = (await tx.get(ref)).data();
      if (!c || c.organizationId !== org) throw new Error("NOT_FOUND");
      if (c.status !== "pending") throw new Error("CONFLICT: This request was already decided");
      tx.update(ref, { status, reviewNote: note || null, reviewedAt: FieldValue.serverTimestamp(), reviewedBy: user.uid, reviewedByName: user.name || user.email || user.uid });
      if (status === "approved") {
        applyAttendanceChange(tx, org, c.employeeId, c.date, { ...(c.checkIn ? { checkIn: c.checkIn } : {}), ...(c.checkOut ? { checkOut: c.checkOut } : {}), ...(markAs ? { markAs } : {}) }, settings, user, `Correction approved${note ? `: ${note}` : ""}`);
      }
    });
    await adminAudit(request, user, `attendance.correction_${status === "approved" ? "approve" : "reject"}`, { targetUid: emp?.uid, targetEmployeeId: pre.employeeId, targetName: emp?.name || pre.employeeName, details: { date: pre.date, note, markAs } });
    if (emp) await notify({ uid: emp.uid, employeeId: emp.employeeId, organizationId: org, role: emp.role }, { type: "attendance", title: `Correction ${status}`, body: `Your attendance correction for ${pre.date} was ${status}${note ? `: ${note}` : "."}`, link: "/me/attendance" }).catch(() => {});
    return NextResponse.json({ ok: true });
  } catch (e) { return errorResponse(e); }
}
