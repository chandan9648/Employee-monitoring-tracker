import { NextRequest, NextResponse } from "next/server";
import { errorResponse } from "@/lib/monitoring/http";
import { summaryId } from "@/lib/monitoring/summary";
import { monthDays } from "@/lib/employee/policy";
import { getSettings, getShifts, withShift } from "@/lib/employee/server";
import { activeStaff, directory, filterStaff, requireAdminPerm } from "@/lib/admin/server";
import { aggregate, attendanceData, dayRows, dirName, today } from "@/lib/admin/data";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/, MONTH_RE = /^\d{4}-\d{2}$/;

/**
 * ?view=daily&date=YYYY-MM-DD   every monitored employee's attendance for one day (first login, last logout, late,
 *                               early, worked, overtime, status) with totals and the absent list.
 * ?view=monthly&month=YYYY-MM   status matrix (employees × days) with per-employee totals; add &employeeId= for one
 *                               employee's calendar.
 * Filters: department, location.
 */
export async function GET(request: NextRequest) {
  try {
    const { user } = await requireAdminPerm(request, "attendance.view");
    const org = user.organizationId;
    const p = new URL(request.url).searchParams;
    const [settings, shifts] = await Promise.all([getSettings(org), getShifts(org)]);
    const t = today();
    const settingsFor = (shiftId: string | null) => withShift(settings, shifts.find(s => s.id === shiftId));

    if (p.get("view") === "monthly") {
      const month = MONTH_RE.test(p.get("month") || "") ? p.get("month")! : t.slice(0, 7);
      const dates = monthDays(month);
      const empParam = p.get("employeeId");
      let staff = filterStaff(await activeStaff(org), p);
      if (empParam) {
        const e = (await directory(org)).find(x => x.employeeId === empParam || x.uid === empParam);
        if (!e) throw new Error("NOT_FOUND");
        staff = [e];
      }
      const { sums, att, leaves } = await attendanceData(org, dates[0], dates[dates.length - 1], empParam ? staff[0].employeeId : undefined);
      const rows = staff.map(e => {
        const days = dayRows(e.employeeId, dates, sums, att, leaves, settingsFor(e.shiftId));
        return { uid: e.uid, employeeId: e.employeeId, name: dirName(e), department: e.department, totals: aggregate(days.filter(d => d.date <= t)), days: empParam ? days : undefined, statuses: days.map(d => d.status) };
      });
      return NextResponse.json({ view: "monthly", month, dates, today: t, rows, workingDays: settings.workingDays, holidays: settings.holidays.filter(h => h.startsWith(month)) });
    }

    const date = DATE_RE.test(p.get("date") || "") && p.get("date")! <= t ? p.get("date")! : t;
    const staff = filterStaff(await activeStaff(org), p);
    const { sums, att, leaves } = await attendanceData(org, date, date);
    const rows = staff.map(e => {
      const [d] = dayRows(e.employeeId, [date], sums, att, leaves, settingsFor(e.shiftId));
      const shift = shifts.find(s => s.id === e.shiftId);
      return { id: summaryId(org, e.employeeId, date), uid: e.uid, employeeId: e.employeeId, name: dirName(e), department: e.department, designation: e.designation, shift: shift ? `${shift.name} (${shift.start}–${shift.end})` : `${settings.shift.start}–${settings.shift.end}`, ...d };
    });
    const count = (s: string) => rows.filter(r => r.status === s).length;
    return NextResponse.json({
      view: "daily", date, today: t, rows,
      totals: {
        employees: rows.length, present: count("present") + count("in_progress"), halfDay: count("half_day"), absent: count("absent"), leave: count("leave"),
        late: rows.filter(r => r.lateMinutes > 0).length, early: rows.filter(r => r.earlyMinutes > 0).length,
        workedSeconds: rows.reduce((a, r) => a + r.workedSeconds, 0), overtimeSeconds: rows.reduce((a, r) => a + r.overtimeSeconds, 0)
      },
      policy: { shift: settings.shift, presentMinHours: settings.presentMinHours, halfDayMinHours: settings.halfDayMinHours, overtimeAfterHours: settings.overtimeAfterHours }
    });
  } catch (e) { return errorResponse(e); }
}
