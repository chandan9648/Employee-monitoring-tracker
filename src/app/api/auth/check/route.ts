import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/monitoring/auth";
import { errorResponse } from "@/lib/monitoring/http";
import { clientIp, recordLastIp } from "@/lib/security/ip";

export const dynamic = "force-dynamic";

/**
 * Called once when the app opens after sign-in. requireUser enforces the account's network lock (403 IP_NOT_ALLOWED
 * with the detected IP), so a blocked person sees why at once. Also remembers the IP used, for the employee form.
 */
export async function GET(request: NextRequest) {
  try {
    const user = await requireUser(request);
    const ip = clientIp(request);
    await recordLastIp(user.uid, ip).catch(e => console.error("last ip record failed", e));
    return NextResponse.json({ ok: true, ip });
  } catch (e) { return errorResponse(e); }
}
