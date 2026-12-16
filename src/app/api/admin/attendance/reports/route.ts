import { NextRequest, NextResponse } from "next/server";
import { errorResponse } from "@/lib/monitoring/http";
import { getSettings } from "@/lib/employee/server";
import { activeStaff, filterStaff, requireAdminPerm } from "@/lib/admin/server";
import { rangeFrom } from "@/lib/admin/data";
import { employeeMetrics } from "@/lib/admin/reports";

// Attendance summary per employee for a range (?preset= or ?from=&to=, max 92 days; filters department, employeeId).
export async function GET(request: NextRequest) {
  try {
    const { user } = await requireAdminPerm(request, "attendance.view");
    const org = user.organizationId;
    const p = new URL(request.url).searchParams;
    const { from, to, dates } = rangeFrom(p, 92);
    const staff = filterStaff(await activeStaff(org), p);
    const metrics = await employeeMetrics(org, staff, from, to, dates, await getSettings(org));
    return NextResponse.json({
      range: { from, to, days: dates.length },
      rows: metrics.map(m => ({ uid: m.uid, employeeId: m.employeeId, name: m.name, department: m.department, present: m.present, halfDay: m.halfDay, absent: m.absent, leave: m.leave, late: m.late, early: m.early, daysWorked: m.daysWorked, workedSeconds: m.workedSeconds, overtimeSeconds: m.overtimeSeconds, attendancePercent: m.attendancePercent, avgPerDaySeconds: m.avgPerDaySeconds }))
    });
  } catch (e) { return errorResponse(e); }
}
