import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { requireUser } from "@/lib/monitoring/auth";
import { errorResponse } from "@/lib/monitoring/http";
import { heartbeatSchema } from "@/lib/monitoring/schemas";
import { ownSession, sessionRef } from "@/lib/monitoring/sessions";

export async function POST(request: NextRequest) {
  try {
    const user = await requireUser(request);
    const parsed = heartbeatSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
    const own = await ownSession(user, parsed.data.sessionId);
    if (!own) return NextResponse.json({ error: "Session not found" }, { status: 404 });
    if (own.data.status === "ended") return NextResponse.json({ error: "Session ended" }, { status: 409 });
    await sessionRef(parsed.data.sessionId).update({
      lastHeartbeatAt: FieldValue.serverTimestamp(),
      lastVisibility: parsed.data.visibility,
      // A heartbeat proves the page is open; it must not cancel a break. Activity batches set active/idle.
      ...(own.data.status === "on_break" ? {} : own.data.status === "disconnected" ? { status: "active" } : {}),
      updatedAt: FieldValue.serverTimestamp()
    });
    return NextResponse.json({ ok: true, status: own.data.status });
  } catch (e) { return errorResponse(e); }
}
