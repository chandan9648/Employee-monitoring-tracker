import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/firebase/admin";
import { requireEmployee } from "@/lib/monitoring/auth";
import { errorResponse } from "@/lib/monitoring/http";
import { toMs } from "@/lib/monitoring/members";
import { orgDateParts } from "@/lib/monitoring/summary";
import { attendancePercent, monthDays } from "@/lib/employee/policy";
import { attendanceDays, getEmployeeSettings, listLeaves, monthOf } from "@/lib/employee/server";

// Month calendar (?month=YYYY-MM, default current) with daily status, check-in/out and hours, plus correction requests.
export async function GET(request: NextRequest) {
  try {
    const user = await requireEmployee(request);
    const today = orgDateParts(new Date()).date;
    const q = new URL(request.url).searchParams.get("month") || "";
    const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(q) && q <= monthOf(today) ? q : monthOf(today);
    const [settings, leaves, corr] = await Promise.all([
      getEmployeeSettings(user), listLeaves(user),
      db.collection("attendance_corrections").where("organizationId", "==", user.organizationId).where("employeeId", "==", user.employeeId).get()
    ]);
    const days = await attendanceDays(user, monthDays(month), settings, leaves);
    const past = days.filter(d => d.date <= today);
    const corrections = corr.docs.map(d => {
      const x = d.data();
      return { id: d.id, date: x.date, checkIn: x.checkIn || null, checkOut: x.checkOut || null, reason: x.reason, status: x.status, reviewNote: x.reviewNote || null, createdAt: toMs(x.createdAt) };
    }).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    return NextResponse.json({
      month, today, shift: settings.shift, presentMinHours: settings.presentMinHours, expectedDailyHours: settings.expectedDailyHours,
      days,
      summary: {
        percent: attendancePercent(past.map(d => d.status)),
        present: past.filter(d => d.status === "present").length, halfDay: past.filter(d => d.status === "half_day").length,
        absent: past.filter(d => d.status === "absent").length, leave: days.filter(d => d.status === "leave").length,
        late: past.filter(d => d.lateMinutes > 0).length, early: past.filter(d => d.earlyMinutes > 0).length,
        workedSeconds: past.reduce((a, d) => a + d.workedSeconds, 0)
      },
      corrections
    });
  } catch (e) { return errorResponse(e); }
}
