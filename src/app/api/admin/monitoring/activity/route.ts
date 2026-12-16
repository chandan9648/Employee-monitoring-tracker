import { NextRequest, NextResponse } from "next/server";
import { errorResponse } from "@/lib/monitoring/http";
import { dayActivity } from "@/lib/monitoring/activity";
import { directory, requireAdminPerm } from "@/lib/admin/server";

// One employee's activity for a day with the 5–10 s interval timeline (?employeeId=&date=&hour=).
export async function GET(request: NextRequest) {
  try {
    const { user } = await requireAdminPerm(request, "monitoring.view");
    const params = new URL(request.url).searchParams;
    const id = params.get("employeeId") || "";
    // Only employees of the caller's organization can be looked up (others look like they don't exist).
    const emp = (await directory(user.organizationId)).find(e => e.employeeId === id || e.uid === id);
    if (!emp) throw new Error("NOT_FOUND");
    return NextResponse.json({ employee: { uid: emp.uid, employeeId: emp.employeeId, name: emp.name || emp.email }, ...(await dayActivity(user.organizationId, emp.employeeId, params)) });
  } catch (e) { return errorResponse(e); }
}
