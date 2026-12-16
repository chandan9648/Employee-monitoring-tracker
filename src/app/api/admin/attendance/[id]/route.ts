import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/firebase/admin";
import { errorResponse } from "@/lib/monitoring/http";
import { summaryId } from "@/lib/monitoring/summary";
import { getSettings, getShifts, notify, withShift } from "@/lib/employee/server";
import { attendanceEditSchema, zodError } from "@/lib/admin/schemas";
import { adminAudit, directory, requireAdminPerm } from "@/lib/admin/server";
import { applyAttendanceChange } from "@/lib/admin/attendance";
import { canManageAccount } from "@/lib/admin/permissions";
import { today } from "@/lib/admin/data";

const bodySchema = attendanceEditSchema.extend({
  employeeId: z.string().min(1).max(128),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  markAs: z.enum(["present", "half_day", "absent"]).nullable().optional()
});

/**
 * Edits one attendance record (id = attendance doc id). Times are org-timezone HH:MM; late/early are recomputed
 * with the employee's shift. Every edit needs a reason, is kept in the record's history and is audit-logged.
 */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requireAdminPerm(request, "attendance.approve");
    const { id } = await params;
    const parsed = bodySchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: zodError(parsed.error) }, { status: 400 });
    const d = parsed.data;
    const org = user.organizationId;
    // The id must be this organization's record for that employee and date — never trust it on its own.
    if (summaryId(org, d.employeeId, d.date) !== id) throw new Error("NOT_FOUND");
    if (d.date > today()) throw new Error("BAD_REQUEST: Can't edit a future date");
    const emp = (await directory(org)).find(e => e.employeeId === d.employeeId);
    if (!emp) throw new Error("NOT_FOUND");
    if (emp.uid === user.uid) throw new Error("FORBIDDEN"); // nobody edits their own attendance
    if (!canManageAccount(user.role, emp.role)) throw new Error("FORBIDDEN");
    if (d.checkIn && d.checkOut && d.checkOut <= d.checkIn) throw new Error("BAD_REQUEST: Check-out must be after check-in");
    const settings = withShift(await getSettings(org), (await getShifts(org)).find(s => s.id === emp.shiftId));
    await db.runTransaction(async tx => { applyAttendanceChange(tx, org, emp.employeeId, d.date, { checkIn: d.checkIn, checkOut: d.checkOut, markAs: d.markAs }, settings, user, d.note); });
    await adminAudit(request, user, "attendance.edit", { targetUid: emp.uid, targetEmployeeId: emp.employeeId, targetName: emp.name || emp.email, details: { date: d.date, checkIn: d.checkIn, checkOut: d.checkOut, markAs: d.markAs, note: d.note } });
    await notify({ uid: emp.uid, employeeId: emp.employeeId, organizationId: org, role: emp.role }, { type: "attendance", title: "Attendance updated by HR", body: `Your attendance for ${d.date} was updated: ${d.note}`, link: "/me/attendance" }).catch(() => {});
    return NextResponse.json({ ok: true });
  } catch (e) { return errorResponse(e); }
}
