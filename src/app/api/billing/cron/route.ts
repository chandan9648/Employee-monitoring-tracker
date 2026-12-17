import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { errorResponse } from "@/lib/monitoring/http";
import { companiesCol, toBilling } from "@/lib/billing/state";
import { notifyTransition, reconcileSubscription, syncBillingAlerts } from "@/lib/billing/server";

export const dynamic = "force-dynamic";

/**
 * Daily billing job (Cloud Scheduler / cron, header `x-cron-secret: <CRON_SECRET>`):
 * - re-reads from Razorpay subscriptions whose trial, charge date or paid period has passed (catches missed webhooks);
 * - raises "trial ending", "renewal approaching" and "expired" notifications (idempotent).
 */
export async function POST(request: NextRequest) {
  try {
    const secret = process.env.CRON_SECRET || "";
    const given = request.headers.get("x-cron-secret") || "";
    if (!secret || given.length !== secret.length || !timingSafeEqual(Buffer.from(given), Buffer.from(secret))) throw new Error("UNAUTHORIZED");
    const now = Date.now();
    const snap = await companiesCol().get();
    let reconciled = 0, failed = 0;
    for (const doc of snap.docs) {
      const b = toBilling(doc.id, doc.data());
      const due = [b.trialEndsAt, b.nextChargeAt, b.currentPeriodEnd].some(t => t !== null && t < now) && ["trialing", "authenticated", "active", "pending", "cancelled"].includes(b.subscriptionStatus);
      if (b.razorpaySubscriptionId && due) {
        try { const r = await reconcileSubscription(b.razorpaySubscriptionId, "cron"); if (r) await notifyTransition(r); reconciled++; }
        catch (e) { failed++; console.error("billing cron reconcile failed", doc.id, e instanceof Error ? e.message : e); }
      }
      await syncBillingAlerts(doc.id).catch(e => console.error("billing alerts failed", doc.id, e));
    }
    return NextResponse.json({ ok: true, companies: snap.size, reconciled, failed });
  } catch (e) { return errorResponse(e); }
}
