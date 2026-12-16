import { NextRequest, NextResponse } from "next/server";
import { errorResponse } from "@/lib/monitoring/http";
import { focusRatio } from "@/lib/employee/policy";
import { getSettings } from "@/lib/employee/server";
import { activeStaff, filterStaff, requireAdminPerm } from "@/lib/admin/server";
import { rangeFrom } from "@/lib/admin/data";
import { employeeMetrics } from "@/lib/admin/reports";

/**
 * Performance analytics for a range (max 92 days): per-employee metrics and transparent score, department
 * aggregates, the daily team trend and CRM module usage. The score formula and weights are returned too.
 */
export async function GET(request: NextRequest) {
  try {
    const { user } = await requireAdminPerm(request, "performance.view");
    const org = user.organizationId;
    const p = new URL(request.url).searchParams;
    const { from, to, dates } = rangeFrom(p, 92);
    const settings = await getSettings(org);
    const staff = filterStaff(await activeStaff(org), p);
    const metrics = await employeeMetrics(org, staff, from, to, dates, settings);
    const employees = metrics.map(m => ({
      uid: m.uid, employeeId: m.employeeId, name: m.name, department: m.department, designation: m.designation,
      workedSeconds: m.workedSeconds, activeSeconds: m.activeSeconds, idleSeconds: m.idleSeconds, breakSeconds: m.breakSeconds, overtimeSeconds: m.overtimeSeconds,
      daysWorked: m.daysWorked, avgPerDaySeconds: m.avgPerDaySeconds, attendancePercent: m.attendancePercent, focusRatio: m.focusRatio, hoursPercent: m.hoursPercent,
      taskCompletion: m.tasks.completionRate, tasksTotal: m.tasks.total, tasksCompleted: m.tasks.completed, onTimeRate: m.tasks.onTimeRate, score: m.score,
      daily: m.days.map(d => d.workedSeconds)
    })).sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
    const deps = new Map<string, typeof employees>();
    for (const e of employees) { if (!deps.has(e.department)) deps.set(e.department, []); deps.get(e.department)!.push(e); }
    const avg = (v: (number | null)[]) => { const x = v.filter((n): n is number => n !== null); return x.length ? Math.round((x.reduce((a, b) => a + b, 0) / x.length) * 10) / 10 : null; };
    const departments = [...deps.entries()].map(([name, list]) => ({
      name, headcount: list.length, workedSeconds: list.reduce((a, e) => a + e.workedSeconds, 0), avgWorkedSeconds: Math.round(list.reduce((a, e) => a + e.workedSeconds, 0) / list.length),
      attendancePercent: avg(list.map(e => e.attendancePercent)), focusRatio: focusRatio(list.reduce((a, e) => a + e.activeSeconds, 0), list.reduce((a, e) => a + e.idleSeconds, 0)),
      taskCompletion: avg(list.map(e => e.taskCompletion)), score: avg(list.map(e => e.score))
    })).sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
    const trend = dates.map((date, i) => {
      let active = 0, idle = 0, people = 0;
      for (const m of metrics) { const d = m.days[i]; active += d.activeSeconds; idle += d.idleSeconds; if (d.workedSeconds) people++; }
      return { date, activeSeconds: active, idleSeconds: idle, avgWorkedSeconds: people ? Math.round((active + idle) / people) : 0, focusRatio: focusRatio(active, idle) };
    });
    const modules: Record<string, number> = {};
    for (const m of metrics) for (const [k, v] of Object.entries(m.modules)) modules[k] = (modules[k] || 0) + v;
    return NextResponse.json({
      range: { from, to, days: dates.length }, employees, departments, trend,
      modules: Object.entries(modules).map(([name, seconds]) => ({ name, seconds })).sort((a, b) => b.seconds - a.seconds),
      team: { score: avg(employees.map(e => e.score)), attendancePercent: avg(employees.map(e => e.attendancePercent)), focusRatio: focusRatio(employees.reduce((a, e) => a + e.activeSeconds, 0), employees.reduce((a, e) => a + e.idleSeconds, 0)), taskCompletion: avg(employees.map(e => e.taskCompletion)), workedSeconds: employees.reduce((a, e) => a + e.workedSeconds, 0) },
      formula: { weights: settings.performanceWeights, expectedDailyHours: settings.expectedDailyHours }
    });
  } catch (e) { return errorResponse(e); }
}
