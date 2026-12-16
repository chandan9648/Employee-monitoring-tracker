import { NextRequest, NextResponse } from "next/server";
import { errorResponse } from "@/lib/monitoring/http";
import { activeStaff, requireAdminPerm } from "@/lib/admin/server";
import { liveByEmployee } from "@/lib/admin/data";

// Live counts across the organization's monitored staff (one query on open sessions).
export async function GET(request: NextRequest) {
  try {
    const { user } = await requireAdminPerm(request, "monitoring.view");
    const [staff, live] = await Promise.all([activeStaff(user.organizationId), liveByEmployee(user.organizationId)]);
    const c = { active: 0, idle: 0, on_break: 0, disconnected: 0, offline: 0, multiDevice: 0 };
    for (const e of staff) { const l = live.get(e.employeeId); c[l.status]++; if (l.openSessions > 1) c.multiDevice++; }
    return NextResponse.json({ totalEmployees: staff.length, totalOnline: c.active + c.idle + c.on_break, active: c.active, idle: c.idle, onBreak: c.on_break, disconnected: c.disconnected, offline: c.offline, multiDevice: c.multiDevice });
  } catch (e) { return errorResponse(e); }
}
