import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/firebase/admin";
import { requireUser } from "@/lib/monitoring/auth";
import { errorResponse } from "@/lib/monitoring/http";

export async function GET(request: NextRequest) {
  try {
    const user = await requireUser(request);
    const snap = await db.collection("employee_sessions")
      .where("organizationId", "==", user.organizationId)
      .where("employeeId", "==", user.employeeId)
      .where("status", "in", ["active", "idle", "disconnected"])
      .orderBy("loginAt", "desc").limit(1).get();
    const doc = snap.docs[0];
    return NextResponse.json({ session: doc ? { id: doc.id, ...doc.data() } : null });
  } catch (e) { return errorResponse(e); }
}
