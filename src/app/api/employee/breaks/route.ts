import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/firebase/admin";
import { requireEmployee } from "@/lib/monitoring/auth";
import { errorResponse } from "@/lib/monitoring/http";
import { num } from "@/lib/monitoring/members";
import { resolveRange } from "@/lib/monitoring/detail";
import { ownSession, publicSession } from "@/lib/monitoring/sessions";
import { summaryId } from "@/lib/monitoring/summary";
import { BREAK_TYPES } from "@/lib/employee/policy";
import { getEmployeeSettings } from "@/lib/employee/server";

type LogEntry = { id: string; type: string; startAt: number; endAt: number; seconds: number };

// Break history for a range (from daily summaries — no index needed), today's usage vs limits, and the open break.
export async function GET(request: NextRequest) {
  try {
    const user = await requireEmployee(request);
    const days = resolveRange(new URL(request.url).searchParams);
    const settings = await getEmployeeSettings(user);
    const [sums, emp] = await Promise.all([
      db.getAll(...days.map(d => db.collection("activity_summaries").doc(summaryId(user.organizationId, user.employeeId, d)))),
      db.collection("employees").doc(user.uid).get()
    ]);
    const perDay = days.map((date, i) => {
      const s = sums[i].data() || {};
      const log = ((s.breakLog || []) as LogEntry[]).sort((a, b) => b.startAt - a.startAt);
      return { date, totalSeconds: num(s.breakSeconds), count: num(s.breaks), byType: Object.fromEntries(BREAK_TYPES.map(t => [t, num(s.breakByType?.[t])])), log };
    }).reverse();
    const sessionId = emp.data()?.currentSessionId as string | undefined;
    const own = sessionId ? await ownSession(user, sessionId) : null;
    const current = own && own.data.status === "on_break" ? publicSession(sessionId!, own.data) : null;
    const todayRow = perDay.find(d => d.date === days[days.length - 1]);
    return NextResponse.json({
      range: { from: days[0], to: days[days.length - 1] },
      limits: settings.breakLimits,
      today: todayRow || null,
      current: current ? { type: current.breakType, startedAt: current.breakStartedAt } : null,
      days: perDay,
      totals: { seconds: perDay.reduce((a, d) => a + d.totalSeconds, 0), count: perDay.reduce((a, d) => a + d.count, 0) }
    });
  } catch (e) { return errorResponse(e); }
}
