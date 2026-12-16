import { NextRequest, NextResponse } from "next/server";
import { errorResponse } from "@/lib/monitoring/http";
import { LEAVE_TYPES } from "@/lib/employee/policy";
import { getSettings, leaveBalance } from "@/lib/employee/server";
import { directory, requireAdminPerm } from "@/lib/admin/server";
import { dirName, orgLeaves, today } from "@/lib/admin/data";

/**
 * Leave applications (?status, type, employeeId, department, month=YYYY-MM for the calendar), balances per employee
 * for the year, and department-wise totals.
 */
export async function GET(request: NextRequest) {
  try {
    const { user } = await requireAdminPerm(request, ["leave.view", "leave.approve"]);
    const org = user.organizationId;
    const p = new URL(request.url).searchParams;
    const [leaves, dir, settings] = await Promise.all([orgLeaves(org), directory(org), getSettings(org)]);
    const byId = new Map(dir.map(e => [e.employeeId, e]));
    const all = leaves.map(l => { const e = byId.get(l.employeeId); return { ...l, uid: e?.uid || null, name: e ? dirName(e) : l.employeeName || l.employeeId, department: e?.department || "" }; });
    const st = p.get("status"), type = p.get("type"), emp = p.get("employeeId"), dep = p.get("department"), month = p.get("month");
    const items = all.filter(l => (!st || l.status === st) && (!type || l.type === type) && (!emp || l.employeeId === emp) && (!dep || l.department === dep)
      && (!month || (l.from.slice(0, 7) <= month && l.to.slice(0, 7) >= month)));
    const year = (p.get("year") || today().slice(0, 4)).slice(0, 4);
    const staff = dir.filter(e => e.active && !["super_admin", "admin", "hr"].includes(e.role));
    const balances = staff.map(e => ({ uid: e.uid, employeeId: e.employeeId, name: dirName(e), department: e.department, custom: !!e.leaveQuota, balance: leaveBalance(all.filter(l => l.employeeId === e.employeeId), settings, e.leaveQuota || undefined, year) }));
    const deps = new Map<string, Record<string, number>>();
    for (const l of all) if (l.status === "approved" && l.from.startsWith(year)) {
      const k = l.department || "Unassigned";
      const r = deps.get(k) || Object.fromEntries([...LEAVE_TYPES.map(t => [t, 0]), ["requests", 0]]);
      r[l.type] = (r[l.type] || 0) + l.days; r.requests++;
      deps.set(k, r);
    }
    return NextResponse.json({
      items, counts: { pending: all.filter(l => l.status === "pending").length, approved: all.filter(l => l.status === "approved").length, rejected: all.filter(l => l.status === "rejected").length },
      balances, year, policy: settings.leavePolicy, holidays: settings.holidays,
      departments: [...deps.entries()].map(([department, r]) => ({ department, ...r })).sort((a, b) => a.department.localeCompare(b.department))
    });
  } catch (e) { return errorResponse(e); }
}
