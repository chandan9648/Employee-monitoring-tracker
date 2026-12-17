import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { errorResponse } from "@/lib/monitoring/http";
import { adminAudit } from "@/lib/admin/server";
import { zodError } from "@/lib/admin/schemas";
import { isLive } from "@/lib/billing/core";
import { cancelSchema } from "@/lib/billing/schemas";
import { cancelSubscription } from "@/lib/billing/razorpay";
import { companyBillingRef, getBilling, invalidateBilling } from "@/lib/billing/state";
import { applySubscriptionEntity, billingAudit, billingNotify, notifyTransition, requireBilling, subsCol } from "@/lib/billing/server";

/**
 * Cancels the company's subscription now or at the end of the current billing cycle (Razorpay `cancel_at_cycle_end`).
 * No company or employee data is deleted; a cancelled company keeps access until its paid-through date.
 */
export async function POST(request: NextRequest) {
  try {
    const { user } = await requireBilling(request, "billing.manage", { write: true });
    const org = user.organizationId;
    const parsed = cancelSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: zodError(parsed.error) }, { status: 400 });
    const billing = await getBilling(org, true);
    const id = billing.razorpaySubscriptionId;
    if (!id || !isLive(billing.subscriptionStatus)) throw new Error("BAD_REQUEST: There is no active subscription to cancel");
    // Before the first charge (trial / authorized) there is no paid cycle to run out: cancel immediately.
    const atCycleEnd = parsed.data.when === "cycle_end" && billing.subscriptionStatus === "active";
    const sub = await cancelSubscription(id, atCycleEnd);
    await subsCol().doc(id).set({ cancelAtCycleEnd: atCycleEnd, cancelRequestedAt: FieldValue.serverTimestamp(), cancelRequestedBy: user.uid, cancelReason: parsed.data.reason || null }, { merge: true });
    if (atCycleEnd) await companyBillingRef(org).set({ cancelAtCycleEnd: true, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    const r = await applySubscriptionEntity(sub, `user:${user.uid}`);
    if (r) await notifyTransition(r);
    invalidateBilling(org);
    await billingAudit({ companyId: org, action: atCycleEnd ? "cancel_scheduled" : "cancelled", previousPlan: billing.planId, newPlan: null, performedBy: user.uid, details: { subscriptionId: id, reason: parsed.data.reason || null } });
    await adminAudit(request, user, "billing.cancel", { details: { subscriptionId: id, when: atCycleEnd ? "cycle_end" : "now" } });
    if (atCycleEnd) await billingNotify(org, `cancelsched_${id}`, "Cancellation scheduled", `Your subscription will not renew. Access continues until ${billing.currentPeriodEnd ? new Date(billing.currentPeriodEnd).toLocaleDateString("en-IN", { dateStyle: "medium" }) : "the end of the period"}.`);
    return NextResponse.json({ ok: true, when: atCycleEnd ? "cycle_end" : "now", accessUntil: atCycleEnd ? billing.currentPeriodEnd : (sub.current_end && sub.current_end * 1000 > Date.now() ? sub.current_end * 1000 : null) });
  } catch (e) { return errorResponse(e); }
}
