import { NextRequest, NextResponse } from "next/server";
import { errorResponse } from "@/lib/monitoring/http";
import { num } from "@/lib/monitoring/members";
import { BREAK_TYPES } from "@/lib/employee/policy";
import { getSettings } from "@/lib/employee/server";
import { activeStaff, filterStaff, requireAdminPerm } from "@/lib/admin/server";
import { dirName, liveByEmployee, summariesInRange, today } from "@/lib/admin/data";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
type LogEntry = { id: string; type: string; startAt: number; endAt: number; seconds: number };

/**
 * Breaks for one day (?date=): breaks in progress right now, every break taken (start, end, duration, type) and
 * per-employee totals by type checked against the break policy (excessive breaks are flagged).
 */
export async function GET(request: NextRequest) {
  try {
    const { user } = await requireAdminPerm(request, "breaks.view");
    const org = user.organizationId;
    const p = new URL(request.url).searchParams;
    const t = today();
    const date = DATE_RE.test(p.get("date") || "") && p.get("date")! <= t ? p.get("date")! : t;
    const [staff, settings, live, sums] = await Promise.all([activeStaff(org), getSettings(org), liveByEmployee(org), summariesInRange(org, date, date, { fields: ["breakLog"] })]);
    const list = filterStaff(staff, p);
    const limits = settings.breakLimits;
    const now = Date.now();
    const active = list.map(e => ({ e, l: live.get(e.employeeId) })).filter(x => x.l.status === "on_break" && x.l.breakStartedAt).map(({ e, l }) => {
      const minutes = Math.floor((now - l.breakStartedAt!) / 60_000), type = l.breakType || "personal";
      return { uid: e.uid, employeeId: e.employeeId, name: dirName(e), department: e.department, type, startedAt: l.breakStartedAt, minutes, limit: limits[type as "lunch"] ?? null, over: minutes > (limits[type as "lunch"] ?? Infinity) };
    }).sort((a, b) => b.minutes - a.minutes);
    const log: (LogEntry & { uid: string; name: string; over: boolean })[] = [];
    const rows = list.map(e => {
      const s = sums.get(e.employeeId)?.get(date) || {};
      const byType = Object.fromEntries(BREAK_TYPES.map(k => [k, num(s.breakByType?.[k])])) as Record<string, number>;
      for (const b of (s.breakLog || []) as LogEntry[]) log.push({ ...b, uid: e.uid, name: dirName(e), over: b.seconds > (limits[b.type as "lunch"] ?? Infinity) * 60 });
      const total = num(s.breakSeconds);
      const flags = [...BREAK_TYPES.filter(k => byType[k] > limits[k] * 60).map(k => `${k} over ${limits[k]} min`), ...(total > limits.dailyTotal * 60 ? [`daily total over ${limits.dailyTotal} min`] : [])];
      return { uid: e.uid, employeeId: e.employeeId, name: dirName(e), department: e.department, breaks: num(s.breaks), totalSeconds: total, byType, flags };
    }).filter(r => r.breaks > 0 || r.totalSeconds > 0 || active.some(a => a.uid === r.uid));
    log.sort((a, b) => b.startAt - a.startAt);
    return NextResponse.json({
      date, today: t, limits, active, rows, log: log.slice(0, 500),
      totals: { onBreakNow: active.length, breaks: rows.reduce((a, r) => a + r.breaks, 0), totalSeconds: rows.reduce((a, r) => a + r.totalSeconds, 0), excessive: rows.filter(r => r.flags.length).length,
        byType: Object.fromEntries(BREAK_TYPES.map(k => [k, rows.reduce((a, r) => a + r.byType[k], 0)])) }
    });
  } catch (e) { return errorResponse(e); }
}
