import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { db } from "@/lib/firebase/admin";
import { requireEmployee } from "@/lib/monitoring/auth";
import { rateLimitUser } from "@/lib/monitoring/rate-limit";
import { errorResponse } from "@/lib/monitoring/http";
import { toMs } from "@/lib/monitoring/members";
import { getCompany } from "@/lib/admin/server";
import { VERIFICATION_TTL_MINUTES, evaluatePosition, geofenceActive } from "@/lib/geo";

/** Only the reported fix is accepted. Distance and status are always computed here, never taken from the client. */
const verifySchema = z.object({
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
  /** Browser accuracy radius in metres (95% confidence). */
  accuracy: z.number().finite().positive().max(100_000)
}).strict();

/** Whether office GPS verification applies to the caller, its limits, and the caller's last result. */
export async function GET(request: NextRequest) {
  try {
    const user = await requireEmployee(request);
    const [company, emp] = await Promise.all([getCompany(user.organizationId), db.collection("employees").doc(user.uid).get()]);
    const g = company.geofence;
    const lc = emp.data()?.locationCheck;
    return NextResponse.json({
      required: geofenceActive(g), radiusMeters: g.radiusMeters, maxAccuracyMeters: g.maxAccuracyMeters,
      last: lc ? { status: lc.status, at: toMs(lc.at), distanceMeters: lc.distanceMeters ?? null, accuracyMeters: lc.accuracyMeters ?? null } : null
    });
  } catch (e) { return errorResponse(e); }
}

/**
 * Checks one browser position against the office geofence (Haversine on the server) and records the result.
 * A "verified" result lets the next session start (single use, valid for a few minutes). Raw coordinates are
 * not stored: the record keeps who, when, accuracy, distance and the outcome.
 */
export async function POST(request: NextRequest) {
  try {
    const user = await requireEmployee(request);
    rateLimitUser(user.uid, "employeeWrite");
    const parsed = verifySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Location must include a valid latitude, longitude and accuracy." }, { status: 400 });
    const g = (await getCompany(user.organizationId)).geofence;
    if (!geofenceActive(g)) return NextResponse.json({ required: false, status: "not_required" });

    const r = evaluatePosition(g, parsed.data);
    const log = db.collection("location_verifications").doc();
    const record = {
      organizationId: user.organizationId, employeeId: user.employeeId, uid: user.uid, at: FieldValue.serverTimestamp(),
      status: r.status, distanceMeters: r.distanceMeters, accuracyMeters: r.accuracyMeters, radiusMeters: r.radiusMeters, maxAccuracyMeters: r.maxAccuracyMeters,
      userAgent: (request.headers.get("user-agent") || "").slice(0, 200)
    };
    const batch = db.batch();
    batch.create(log, record);
    // Latest result on the employee's own profile doc; session start reads and consumes it in its transaction.
    batch.set(db.collection("employees").doc(user.uid), {
      locationCheck: { id: log.id, status: r.status, at: FieldValue.serverTimestamp(), distanceMeters: r.distanceMeters, accuracyMeters: r.accuracyMeters, usedAt: null, sessionId: null }
    }, { merge: true });
    await batch.commit();

    return NextResponse.json({ required: true, ...r, validForMinutes: r.status === "verified" ? VERIFICATION_TTL_MINUTES : 0 });
  } catch (e) { return errorResponse(e); }
}
