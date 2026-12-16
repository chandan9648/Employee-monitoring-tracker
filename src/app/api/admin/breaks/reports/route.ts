import { NextRequest, NextResponse } from "next/server";
import { errorResponse } from "@/lib/monitoring/http";
import { num } from "@/lib/monitoring/members";
import { BREAK_TYPES } from "@/lib/employee/policy";
import { getSettings } from "@/lib/employee/server";
import { activeStaff, filterStaff, requireAdminPerm } from "@/lib/admin/server";
import { dirName, rangeFrom, summariesInRange } from "@/lib/admin/data";

// Break report for a range: per employee by type with days over the limits, and the daily series by type.
export async function GET(request: NextRequest) {
  try {
    const { user } = await requireAdminPerm(request, "breaks.view");
    const org = user.organizationId;
    const p = new URL(request.url).searchParams;
    const { from, to, dates } = rangeFrom(p, 92);
    const [staff, settings, sums] = await Promise.all([activeStaff(org), getSettings(org), summariesInRange(org, from, to)]);
    const list = filterStaff(staff, p);
    const L = settings.breakLimits;
    const daily = dates.map(date => ({ date, ...Object.fromEntries(BREAK_TYPES.map(k => [k, 0])) } as Record<string, number | string>));
    const rows = list.map(e => {
      const byType: Record<string, number> = Object.fromEntries(BREAK_TYPES.map(k => [k, 0]));
      let total = 0, breaks = 0, overDays = 0, days = 0;
      for (const [date, s] of sums.get(e.employeeId) || new Map()) {
        const i = dates.indexOf(date);
        for (const k of BREAK_TYPES) { const v = num(s.breakByType?.[k]); byType[k] += v; if (i >= 0) (daily[i][k] as number) += v; }
        total += num(s.breakSeconds); breaks += num(s.breaks);
        if (num(s.breakSeconds) > 0) days++;
        if (num(s.breakSeconds) > L.dailyTotal * 60 || BREAK_TYPES.some(k => num(s.breakByType?.[k]) > L[k] * 60)) overDays++;
      }
      return { uid: e.uid, employeeId: e.employeeId, name: dirName(e), department: e.department, breaks, totalSeconds: total, byType, overDays, avgPerDaySeconds: days ? Math.round(total / days) : 0 };
    }).sort((a, b) => b.totalSeconds - a.totalSeconds);
    return NextResponse.json({ range: { from, to }, limits: L, rows, daily });
  } catch (e) { return errorResponse(e); }
}
