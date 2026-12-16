import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/firebase/admin";
import { requireUser, requireAdmin } from "@/lib/monitoring/auth";
import { errorResponse } from "@/lib/monitoring/http";
import { OPEN_STATUSES } from "@/lib/monitoring/sessions";

export async function GET(request: NextRequest) {
  try {
    const user = await requireUser(request); requireAdmin(user);
    const snap = await db.collection("employee_sessions")
      .where("organizationId", "==", user.organizationId)
      .where("status", "in", OPEN_STATUSES)
      .limit(500).get();
    const sessions = snap.docs.map(d => ({ id: d.id, ...d.data() } as { id: string; status?: string }));
    const count = (st: string) => sessions.filter(s => s.status === st).length;
    return NextResponse.json({ totalOnline: sessions.length, active: count("active"), idle: count("idle"), onBreak: count("on_break"), sessions });
  } catch (e) { return errorResponse(e); }
}
