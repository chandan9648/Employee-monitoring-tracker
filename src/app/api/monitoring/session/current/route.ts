import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/firebase/admin";
import { requireUser } from "@/lib/monitoring/auth";
import { errorResponse } from "@/lib/monitoring/http";
import { toMs } from "@/lib/monitoring/members";
import { OPEN_STATUSES, RESUME_MS, ownSession, publicSession } from "@/lib/monitoring/sessions";
import { getEmployeeSettings } from "@/lib/employee/server";

// The caller's open session if it is still resumable (recent heartbeat), else null, plus the reminder policy
// the tracker needs (idle reminder and break limits). No composite index needed.
export async function GET(request: NextRequest) {
  try {
    const user = await requireUser(request);
    const [emp, settings] = await Promise.all([db.collection("employees").doc(user.uid).get(), getEmployeeSettings(user)]);
    const id = emp.data()?.currentSessionId as string | undefined;
    const own = id ? await ownSession(user, id) : null;
    const hb = toMs(own?.data.lastHeartbeatAt);
    const resumable = own && OPEN_STATUSES.includes(own.data.status) && hb && Date.now() - hb < RESUME_MS;
    return NextResponse.json({
      session: resumable ? publicSession(id!, own.data) : null,
      policy: {
        idleReminderMinutes: settings.idleReminderMinutes, breakLimits: settings.breakLimits,
        idleThresholdSeconds: settings.idleThresholdSeconds, activityIntervalSeconds: settings.activityIntervalSeconds, sessionTimeoutMinutes: settings.sessionTimeoutMinutes
      }
    });
  } catch (e) { return errorResponse(e); }
}
