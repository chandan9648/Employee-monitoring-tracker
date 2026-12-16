import { NextRequest, NextResponse } from "next/server";
import { adminAuth, db } from "@/lib/firebase/admin";
import { requireUser, requireAdmin } from "@/lib/monitoring/auth";
import { errorResponse } from "@/lib/monitoring/http";
import { activityReport, resolveRange } from "@/lib/monitoring/detail";
import { toMember } from "@/lib/monitoring/members";

// Full monitoring detail for one employee in the caller's organization.
export async function GET(request: NextRequest, { params }: { params: Promise<{ uid: string }> }) {
  try {
    const user = await requireUser(request); requireAdmin(user);
    const { uid } = await params;
    const target = await adminAuth.getUser(uid).catch(() => null);
    // Users from another organization look exactly like users that don't exist.
    if (!target || target.customClaims?.organizationId !== user.organizationId) throw new Error("NOT_FOUND");
    const days = resolveRange(new URL(request.url).searchParams);
    if (!days.length) return NextResponse.json({ error: "Invalid date range" }, { status: 400 });
    const profile = (await db.collection("employees").doc(uid).get()).data();
    const employee = toMember(target, profile);
    return NextResponse.json({ employee, ...(await activityReport(user.organizationId, employee.employeeId, days)) });
  } catch (e) { return errorResponse(e); }
}
