import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { FieldValue } from "firebase-admin/firestore";
import { errorResponse } from "@/lib/monitoring/http";
import { rateLimitUser } from "@/lib/monitoring/rate-limit";
import { toMs } from "@/lib/monitoring/members";
import { eventsCol, notifyTransition, reconcileSubscription, requirePlatformAdmin } from "@/lib/billing/server";

/** Webhook events (default: failed ones) for review. ?status=failed|processed|ignored|processing|all */
export async function GET(request: NextRequest) {
  try {
    await requirePlatformAdmin(request);
    const status = new URL(request.url).searchParams.get("status") || "failed";
    const q = status === "all" ? eventsCol().orderBy("receivedAt", "desc") : eventsCol().where("processingStatus", "==", status).orderBy("receivedAt", "desc");
    const snap = await q.limit(100).get();
    return NextResponse.json({
      items: snap.docs.map(d => {
        const x = d.data();
        return { id: d.id, eventType: x.eventType, processingStatus: x.processingStatus, attempts: x.attempts || 0, error: x.error || null, note: x.note || null, companyId: x.companyId || null, subscriptionId: x.subscriptionId || null, paymentId: x.paymentId || null, receivedAt: toMs(x.receivedAt), processedAt: toMs(x.processedAt) };
      })
    });
  } catch (e) { return errorResponse(e); }
}

/**
 * Recovers a failed event by re-reading its subscription from Razorpay and applying it (Razorpay also retries
 * failed deliveries on its own). Payloads are not stored, so a failed payment.failed record is recovered by Razorpay's retry.
 */
export async function POST(request: NextRequest) {
  try {
    const user = await requirePlatformAdmin(request);
    rateLimitUser(user.uid, "billing");
    const parsed = z.object({ eventId: z.string().min(1).max(120) }).strict().safeParse(await request.json().catch(() => null));
    if (!parsed.success) throw new Error("BAD_REQUEST: eventId is required");
    const ref = eventsCol().doc(parsed.data.eventId);
    const ev = (await ref.get()).data();
    if (!ev) throw new Error("NOT_FOUND");
    if (!ev.subscriptionId) throw new Error("BAD_REQUEST: This event has no subscription to reconcile");
    const r = await reconcileSubscription(ev.subscriptionId, `platform:${user.uid}`);
    if (r) await notifyTransition(r);
    await ref.set({ processingStatus: r ? "processed" : "ignored", reconciledBy: user.uid, processedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(), note: "Reconciled from Razorpay by a platform admin" }, { merge: true });
    return NextResponse.json({ ok: true, status: r?.status ?? null });
  } catch (e) { return errorResponse(e); }
}
