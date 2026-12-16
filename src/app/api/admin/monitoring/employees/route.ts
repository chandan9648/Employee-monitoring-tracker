import { NextRequest, NextResponse } from "next/server";
import { errorResponse } from "@/lib/monitoring/http";
import { num, toMs } from "@/lib/monitoring/members";
import { activeStaff, filterStaff, requireAdminPerm } from "@/lib/admin/server";
import { dirName, liveByEmployee, summariesInRange, today } from "@/lib/admin/data";

/**
 * Real-time monitoring table: every monitored employee with live session state (status, login, last heartbeat,
 * device, current module, multiple devices, stale/disconnected) and today's activity counters.
 * The page polls this every few seconds; it costs one query on open sessions plus one on today's summaries.
 */
export async function GET(request: NextRequest) {
  try {
    const { user } = await requireAdminPerm(request, "monitoring.view", { limit: 600 });
    const params = new URL(request.url).searchParams;
    const t = today();
    const [staffAll, live, sums] = await Promise.all([activeStaff(user.organizationId), liveByEmployee(user.organizationId), summariesInRange(user.organizationId, t, t)]);
    const staff = filterStaff(staffAll, params);
    const rows = staff.map(e => {
      const l = live.get(e.employeeId), s = sums.get(e.employeeId)?.get(t) || {};
      const modules = Object.entries((s.modules || {}) as Record<string, number>).sort((a, b) => b[1] - a[1]);
      return {
        uid: e.uid, employeeId: e.employeeId, name: dirName(e), email: e.email, department: e.department, designation: e.designation, photo: e.photo,
        ...l,
        today: {
          activeSeconds: num(s.activeSeconds), idleSeconds: num(s.idleSeconds), breakSeconds: num(s.breakSeconds), hiddenSeconds: num(s.hiddenSeconds),
          leftClicks: num(s.leftClicks), rightClicks: num(s.rightClicks), doubleClicks: num(s.doubleClicks), keyboardInteractions: num(s.keyboardInteractions), scrollEvents: num(s.scrollEvents),
          firstActivityAt: toMs(s.firstActivityAt), lastActivityAt: toMs(s.lastActivityAt), topModules: modules.slice(0, 3).map(([name, seconds]) => ({ name, seconds: num(seconds) }))
        }
      };
    });
    return NextResponse.json({ at: Date.now(), date: t, rows });
  } catch (e) { return errorResponse(e); }
}
