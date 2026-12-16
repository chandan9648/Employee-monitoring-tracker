import { NextRequest, NextResponse } from "next/server";
import { adminAuth, db } from "@/lib/firebase/admin";
import { requireUser } from "@/lib/monitoring/auth";
import { errorResponse } from "@/lib/monitoring/http";
import { activityReport, resolveRange } from "@/lib/monitoring/detail";
import { toMember } from "@/lib/monitoring/members";

// The signed-in user's own profile and activity report. Always scoped to the caller.
// Used by the admin/HR "My profile" page; the employee panel uses /api/employee/*.
export async function GET(request: NextRequest) {
  try {
    const user = await requireUser(request);
    const days = resolveRange(new URL(request.url).searchParams);
    if (!days.length) return NextResponse.json({ error: "Invalid date range" }, { status: 400 });
    const [authUser, profileSnap] = await Promise.all([adminAuth.getUser(user.uid), db.collection("employees").doc(user.uid).get()]);
    return NextResponse.json({ employee: toMember(authUser, profileSnap.data()), ...(await activityReport(user.organizationId, user.employeeId, days)) });
  } catch (e) { return errorResponse(e); }
}
