import { NextRequest, NextResponse } from "next/server";
import { errorResponse } from "@/lib/monitoring/http";
import { rateLimitUser } from "@/lib/monitoring/rate-limit";
import { getBilling } from "@/lib/billing/state";
import { notifyTransition, reconcileSubscription, requireBilling } from "@/lib/billing/server";

/**
 * "Refresh status": re-reads the company's current and pending subscriptions from Razorpay (server to server) and
 * applies them. Useful after checkout when the webhook is delayed, and for payment recovery.
 */
export async function POST(request: NextRequest) {
  try {
    const { user } = await requireBilling(request, "billing.view");
    rateLimitUser(user.uid, "billing");
    const org = user.organizationId;
    const billing = await getBilling(org, true);
    const ids = [billing.razorpaySubscriptionId, billing.pendingSubscriptionId].filter((v): v is string => !!v);
    for (const id of ids) {
      const r = await reconcileSubscription(id, `sync:${user.uid}`);
      if (r) await notifyTransition(r);
    }
    const after = await getBilling(org, true);
    return NextResponse.json({ ok: true, synced: ids.length, subscriptionStatus: after.subscriptionStatus });
  } catch (e) { return errorResponse(e); }
}
