import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/firebase/admin";
import { requireEmployee } from "@/lib/monitoring/auth";
import { errorResponse } from "@/lib/monitoring/http";
import { num } from "@/lib/monitoring/members";
import { orgDateParts, summaryId } from "@/lib/monitoring/summary";
import { addDays, attendancePercent, classifyDay, focusRatio, weekdayOf } from "@/lib/employee/policy";
import { getEmployeeSettings, leaveByDate, listLeaves, listTasks } from "@/lib/employee/server";

type View = "daily" | "weekly" | "monthly";
const SPAN: Record<View, number> = { daily: 30, weekly: 84, monthly: 183 };

/**
 * Transparent trends for the caller: hours worked, active vs idle, breaks, attendance % and task completion.
 * Each figure is a plain sum or ratio of recorded time — clicks and key counts are shown but never scored.
 */
export async function GET(request: NextRequest) {
  try {
    const user = await requireEmployee(request);
    const q = new URL(request.url).searchParams.get("view");
    const view: View = q === "weekly" || q === "monthly" ? q : "daily";
    const today = orgDateParts(new Date()).date;
    const dates = Array.from({ length: SPAN[view] }, (_, i) => addDays(today, i - SPAN[view] + 1));
    const [settings, leaves, tasks, docs] = await Promise.all([
      getEmployeeSettings(user), listLeaves(user), listTasks(user),
      db.getAll(...dates.map(d => db.collection("activity_summaries").doc(summaryId(user.organizationId, user.employeeId, d))))
    ]);
    const leaveOn = leaveByDate(leaves);
    const rows = dates.map((date, i) => {
      const s = docs[i].data() || {};
      const active = num(s.activeSeconds), idle = num(s.idleSeconds);
      const l = leaveOn.get(date);
      return { date, active, idle, breakSeconds: num(s.breakSeconds), clicks: num(s.leftClicks) + num(s.rightClicks) + num(s.doubleClicks), keys: num(s.keyboardInteractions),
        modules: (s.modules || {}) as Record<string, number>, status: classifyDay({ date, today, workedSeconds: active + idle, leave: l ? { halfDay: l.halfDay } : null, settings }) };
    });

    // Group days into buckets for the chosen view.
    const keyOf = (d: string) => view === "daily" ? d : view === "weekly" ? addDays(d, -((weekdayOf(d) + 6) % 7)) : d.slice(0, 7);
    const buckets = new Map<string, typeof rows>();
    for (const r of rows) { const k = keyOf(r.date); buckets.set(k, [...(buckets.get(k) || []), r]); }
    const series = [...buckets.entries()].map(([key, rs]) => {
      const active = rs.reduce((a, r) => a + r.active, 0), idle = rs.reduce((a, r) => a + r.idle, 0);
      const worked = rs.filter(r => r.active + r.idle > 0).length;
      return {
        key, label: view === "daily" ? key.slice(5) : view === "weekly" ? `Wk ${key.slice(5)}` : new Date(`${key}-01T00:00:00Z`).toLocaleString("en", { month: "short", year: "2-digit", timeZone: "UTC" }),
        workedSeconds: active + idle, activeSeconds: active, idleSeconds: idle, breakSeconds: rs.reduce((a, r) => a + r.breakSeconds, 0),
        daysWorked: worked, avgPerDaySeconds: worked ? Math.round((active + idle) / worked) : 0,
        attendancePercent: attendancePercent(rs.map(r => r.status)), focusRatio: focusRatio(active, idle)
      };
    });

    const modules: Record<string, number> = {};
    for (const r of rows) for (const [m, v] of Object.entries(r.modules)) modules[m] = (modules[m] || 0) + num(v);
    const active = rows.reduce((a, r) => a + r.active, 0), idle = rows.reduce((a, r) => a + r.idle, 0);
    const daysWorked = rows.filter(r => r.active + r.idle > 0).length;
    const done = tasks.filter(t => t.status === "completed");
    const onTime = done.filter(t => !t.dueDate || !t.completedAt || orgDateParts(new Date(t.completedAt)).date <= t.dueDate).length;

    return NextResponse.json({
      view, from: dates[0], to: today, expectedDailyHours: settings.expectedDailyHours,
      series,
      totals: {
        workedSeconds: active + idle, activeSeconds: active, idleSeconds: idle, breakSeconds: rows.reduce((a, r) => a + r.breakSeconds, 0),
        daysWorked, avgPerDaySeconds: daysWorked ? Math.round((active + idle) / daysWorked) : 0,
        focusRatio: focusRatio(active, idle), attendancePercent: attendancePercent(rows.map(r => r.status)),
        clicks: rows.reduce((a, r) => a + r.clicks, 0), keys: rows.reduce((a, r) => a + r.keys, 0)
      },
      tasks: { total: tasks.length, completed: done.length, completionRate: tasks.length ? Math.round((done.length / tasks.length) * 1000) / 10 : null, onTimeRate: done.length ? Math.round((onTime / done.length) * 1000) / 10 : null },
      modules: Object.entries(modules).map(([name, activeSeconds]) => ({ name, activeSeconds })).sort((a, b) => b.activeSeconds - a.activeSeconds)
    });
  } catch (e) { return errorResponse(e); }
}
