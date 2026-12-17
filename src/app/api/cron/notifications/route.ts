import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { errorResponse } from "@/lib/monitoring/http";
import { purgeExpiredNotifications } from "@/lib/notifications/retention";

export const dynamic = "force-dynamic";

/**
 * Deletes notifications that were read more than 24 hours ago (all organizations), plus expired tombstones.
 * Schedule hourly (Cloud Scheduler / cron) with header `x-cron-secret: <CRON_SECRET>`. Opening the notification
 * list also deletes the caller's expired ones, and a Firestore TTL policy on `expireAt` can replace this job.
 */
export async function POST(request: NextRequest) {
  try {
    const secret = process.env.CRON_SECRET || "";
    const given = request.headers.get("x-cron-secret") || "";
    if (!secret || given.length !== secret.length || !timingSafeEqual(Buffer.from(given), Buffer.from(secret))) throw new Error("UNAUTHORIZED");
    return NextResponse.json({ ok: true, deleted: await purgeExpiredNotifications() });
  } catch (e) { return errorResponse(e); }
}
