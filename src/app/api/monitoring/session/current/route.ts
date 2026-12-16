import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/firebase/admin";
import { requireUser } from "@/lib/monitoring/auth";
import { errorResponse } from "@/lib/monitoring/http";
import { toMs } from "@/lib/monitoring/members";
import { OPEN_STATUSES, RESUME_MS, ownSession, publicSession } from "@/lib/monitoring/sessions";

// The caller's open session if it is still resumable (recent heartbeat), else null. No composite index needed.
export async function GET(request: NextRequest) {
  try {
    const user = await requireUser(request);
    const id = (await db.collection("employees").doc(user.uid).get()).data()?.currentSessionId as string | undefined;
    const own = id ? await ownSession(user, id) : null;
    const hb = toMs(own?.data.lastHeartbeatAt);
    const resumable = own && OPEN_STATUSES.includes(own.data.status) && hb && Date.now() - hb < RESUME_MS;
    return NextResponse.json({ session: resumable ? publicSession(id!, own.data) : null });
  } catch (e) { return errorResponse(e); }
}
