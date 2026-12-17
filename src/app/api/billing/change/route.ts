import { NextRequest, NextResponse } from "next/server";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { errorResponse } from "@/lib/monitoring/http";
import { adminAudit } from "@/lib/admin/server";
import { zodError } from "@/lib/admin/schemas";
import { checkPlanChange, priceOf, totalCountFor } from "@/lib/billing/core";
import { changePlanSchema } from "@/lib/billing/schemas";
import { cancelScheduledChanges, updateSubscription } from "@/lib/billing/razorpay";
import { companyBillingRef, getBilling, invalidateBilling } from "@/lib/billing/state";
import { applySubscriptionEntity, billingAudit, billingNotify, ensureRazorpayPlan, getPlan, requireBilling, seatUsage } from "@/lib/billing/server";

/**
 * Upgrade / downgrade / billing-cycle change through Razorpay's Update Subscription API, immediately or at the end
 * of the cycle. Any amount Razorpay charges for an immediate change is decided by Razorpay and appears on its
 * invoice; this app does not compute proration. The company's plan and employee limit change only when
 * Razorpay reports the new plan on the subscription (webhook / fetch), so a scheduled downgrade keeps the current limit.
 */
export async function POST(request: NextRequest) {
  try {
    const { user } = await requireBilling(request, "billing.manage", { write: true });
    const org = user.organizationId;
    const parsed = changePlanSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: zodError(parsed.error) }, { status: 400 });
    const d = parsed.data;
    const billing = await getBilling(org, true);
    if (!billing.razorpaySubscriptionId || billing.subscriptionStatus !== "active" || !billing.planId || !billing.billingCycle)
      throw new Error("BAD_REQUEST: Plans can be changed on an active subscription. During a trial, cancel and subscribe to the plan you want; after a lapse, start a new subscription.");
    if (billing.cancelAtCycleEnd) throw new Error("BAD_REQUEST: The subscription is set to cancel at the end of the cycle; subscribe again after it ends.");
    const [current, next, seatsUsed] = await Promise.all([getPlan(billing.planId), getPlan(d.planId), seatUsage(org)]);
    const check = checkPlanChange({
      current: { planId: current.planId, cycle: billing.billingCycle, limit: current.employeeLimit, price: priceOf(current, billing.billingCycle) },
      next: { planId: next.planId, cycle: d.billingCycle, limit: next.employeeLimit, price: priceOf(next, d.billingCycle), isActive: next.isActive },
      seatsUsed, when: d.when, acknowledgeOverLimit: d.acknowledgeOverLimit
    });
    if (!check.allowed) {
      if (check.error === "OVER_LIMIT_ACK_REQUIRED") return NextResponse.json({ error: check.warning, code: "OVER_LIMIT_ACK_REQUIRED", warning: check.warning }, { status: 409 });
      throw new Error(`BAD_REQUEST: ${check.error}`);
    }
    const { razorpayPlanId, amount } = await ensureRazorpayPlan(next.planId, d.billingCycle);
    const sub = await updateSubscription(billing.razorpaySubscriptionId, {
      planId: razorpayPlanId, when: d.when, ...(d.billingCycle !== billing.billingCycle ? { remainingCount: totalCountFor(d.billingCycle) } : {})
    });
    if (d.when === "cycle_end") {
      const effectiveAt = sub.change_scheduled_at ? sub.change_scheduled_at * 1000 : billing.currentPeriodEnd;
      await companyBillingRef(org).set({ pendingChange: { planId: next.planId, billingCycle: d.billingCycle, effectiveAt: effectiveAt ? Timestamp.fromMillis(effectiveAt) : null, requestedAt: FieldValue.serverTimestamp(), requestedBy: user.uid }, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    }
    await applySubscriptionEntity(sub, `user:${user.uid}`);
    invalidateBilling(org);
    await billingAudit({ companyId: org, action: d.when === "now" ? `${check.direction}` : `${check.direction}_scheduled`, previousPlan: current.planId, newPlan: next.planId, performedBy: user.uid, details: { fromCycle: billing.billingCycle, toCycle: d.billingCycle, when: d.when, amount, seatsUsed, overLimitAcknowledged: !!d.acknowledgeOverLimit } });
    await adminAudit(request, user, "billing.change_plan", { details: { from: `${current.planId}/${billing.billingCycle}`, to: `${next.planId}/${d.billingCycle}`, when: d.when } });
    await billingNotify(org, `change_${billing.razorpaySubscriptionId}_${next.planId}_${d.billingCycle}_${Date.now()}`, d.when === "now" ? "Plan changed" : "Plan change scheduled",
      d.when === "now" ? `Your subscription was moved to ${next.name} (${d.billingCycle}).` : `Your subscription moves to ${next.name} (${d.billingCycle}) at the next renewal.`);
    return NextResponse.json({ ok: true, direction: check.direction, warning: check.warning || null, when: d.when });
  } catch (e) { return errorResponse(e); }
}

/** Cancels a scheduled (end-of-cycle) plan change. */
export async function DELETE(request: NextRequest) {
  try {
    const { user } = await requireBilling(request, "billing.manage", { write: true });
    const org = user.organizationId;
    const billing = await getBilling(org, true);
    if (!billing.razorpaySubscriptionId || !billing.pendingChange) throw new Error("BAD_REQUEST: There is no scheduled plan change");
    const sub = await cancelScheduledChanges(billing.razorpaySubscriptionId);
    await companyBillingRef(org).set({ pendingChange: null, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    await applySubscriptionEntity(sub, `user:${user.uid}`);
    invalidateBilling(org);
    await billingAudit({ companyId: org, action: "scheduled_change_cancelled", previousPlan: billing.pendingChange.planId, newPlan: billing.planId, performedBy: user.uid });
    await adminAudit(request, user, "billing.cancel_scheduled_change", { details: { planId: billing.pendingChange.planId } });
    return NextResponse.json({ ok: true });
  } catch (e) { return errorResponse(e); }
}
