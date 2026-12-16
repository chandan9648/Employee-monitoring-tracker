import { NextRequest, NextResponse } from "next/server";
import { requireEmployee } from "@/lib/monitoring/auth";
import { errorResponse } from "@/lib/monitoring/http";
import { dayActivity } from "@/lib/monitoring/activity";

/** The caller's own activity for one day; see dayActivity. Identity comes from the token only. */
export async function GET(request: NextRequest) {
  try {
    const user = await requireEmployee(request);
    return NextResponse.json(await dayActivity(user.organizationId, user.employeeId, new URL(request.url).searchParams));
  } catch (e) { return errorResponse(e); }
}
