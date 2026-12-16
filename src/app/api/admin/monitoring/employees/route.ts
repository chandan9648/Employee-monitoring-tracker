import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/firebase/admin";
import { requireUser, requireAdmin } from "@/lib/monitoring/auth";
import { errorResponse } from "@/lib/monitoring/http";

export async function GET(request: NextRequest) {
  try {
    const user = await requireUser(request); requireAdmin(user);
    const url = new URL(request.url);
    const employeeId = url.searchParams.get("employeeId");
    let query: FirebaseFirestore.Query = db.collection("employee_sessions")
      .where("organizationId", "==", user.organizationId);
    if (employeeId) query = query.where("employeeId", "==", employeeId);
    const snap = await query.orderBy("loginAt", "desc").limit(100).get();
    return NextResponse.json({ sessions: snap.docs.map(d => ({ id: d.id, ...d.data() })) });
  } catch (e) { return errorResponse(e); }
}
