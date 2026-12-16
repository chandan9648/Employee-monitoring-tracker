import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/firebase/admin";
import { requireUser, requireAdmin } from "@/lib/monitoring/auth";
import { errorResponse } from "@/lib/monitoring/http";

export async function GET(request: NextRequest) {
  try {
    const user = await requireUser(request); requireAdmin(user);
    const snap = await db.collection("employee_sessions")
      .where("organizationId", "==", user.organizationId)
      .where("status", "in", ["active", "idle", "disconnected"])
      .limit(500).get();
    const sessions = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    const active = sessions.filter((s: any) => s.status === "active").length;
    const idle = sessions.filter((s: any) => s.status === "idle").length;
    return NextResponse.json({ totalOnline: sessions.length, active, idle, sessions });
  } catch (e) { return errorResponse(e); }
}
