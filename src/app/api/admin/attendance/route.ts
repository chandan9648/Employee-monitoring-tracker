import { NextRequest, NextResponse } from "next/server";
import { requireUser, requireAdmin } from "@/lib/monitoring/auth";
import { errorResponse } from "@/lib/monitoring/http";
import { resolveRange } from "@/lib/monitoring/detail";
import { daySummaries, isAdminRole, listOrgMembers } from "@/lib/monitoring/members";
import { ORG_TIMEZONE } from "@/lib/monitoring/summary";

// Attendance for one day: every staff member (admin/HR excluded) with first-in, last-out and time totals.
export async function GET(request: NextRequest) {
  try {
    const user = await requireUser(request); requireAdmin(user);
    const [date] = resolveRange(new URL(request.url).searchParams);
    if (!date) return NextResponse.json({ error: "Invalid date" }, { status: 400 });
    const staff = (await listOrgMembers(user.organizationId)).filter(m => !isAdminRole(m.role));
    const sums = await daySummaries(user.organizationId, staff.map(m => m.employeeId), date);
    const rows = staff.map(m => {
      const d = sums.get(m.employeeId)!;
      return { uid: m.uid, name: m.name, email: m.email, department: m.department, role: m.role, disabled: m.disabled,
        present: d.activeSeconds + d.idleSeconds > 0, ...d };
    });
    return NextResponse.json({ date, timezone: ORG_TIMEZONE, rows });
  } catch (e) { return errorResponse(e); }
}
