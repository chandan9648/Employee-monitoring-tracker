import { NextRequest, NextResponse } from "next/server";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { errorResponse } from "@/lib/monitoring/http";
import { adminAudit } from "@/lib/admin/server";
import { zodError } from "@/lib/admin/schemas";
import { evaluateAccess, isLive, totalCountFor } from "@/lib/billing/core";
import { subscribeSchema } from "@/lib/billing/schemas";
import { cancelSubscription, createSubscription, isTestMode, razorpayConfigured, razorpayKeys } from "@/lib/billing/razorpay";
import { accessPolicy, companyBillingRef, getBilling, invalidateBilling } from "@/lib/billing/state";
import {
  billingAudit, billingAuditCol, companyName, ensureRazorpayPlan, getPlan, getPlans, ownerKey, paymentsCol, publicPlan, requireBilling,
  seatUsage, subsCol, toAuditRow, toPaymentRow, toSubRow, trialDays, trialEligibility
} from "@/lib/billing/server";

/** Subscription & Billing overview for the caller's company. */
export async function GET(request: NextRequest) {
  try {
    const ctx = await requireBilling(request, "billing.view");
    const org = ctx.user.organizationId;
    const [billing, plans, seatsUsed, payments, subs, audit] = await Promise.all([
      getBilling(org, true), getPlans(), seatUsage(org),
      paymentsCol().where("companyId", "==", org).orderBy("paymentDate", "desc").limit(50).get(),
      subsCol().where("companyId", "==", org).orderBy("createdAt", "desc").limit(20).get(),
      billingAuditCol().where("companyId", "==", org).orderBy("timestamp", "desc").limit(30).get()
    ]);
    const access = evaluateAccess(billing, Date.now(), accessPolicy());
    const plan = plans.find(p => p.planId === billing.planId) || null;
    const subRows = subs.docs.map(toSubRow);
    const trial = await trialEligibility(org, ctx.user.email, billing);
    return NextResponse.json({
      billing, access, seatsUsed, plan: plan ? publicPlan(plan) : null,
      pendingChangePlan: billing.pendingChange ? publicPlan(plans.find(p => p.planId === billing.pendingChange!.planId) || plans[0]) : null,
      pendingSubscription: subRows.find(s => s.id === billing.pendingSubscriptionId) || null,
      currentSubscription: subRows.find(s => s.id === billing.razorpaySubscriptionId) || null,
      subscriptions: subRows, payments: payments.docs.map(toPaymentRow), audit: audit.docs.map(toAuditRow),
      plans: plans.map(publicPlan), trial: { ...trial, days: trialDays() },
      canManage: ctx.perms.includes("billing.manage"), configured: razorpayConfigured(), testMode: isTestMode()
    });
  } catch (e) { return errorResponse(e); }
}

/**
 * Creates a Razorpay subscription for the caller's company and returns only what Checkout needs. Creating it does
 * NOT grant access: the company changes state only after Razorpay confirms authorization (webhook / server fetch).
 */
export async function POST(request: NextRequest) {
  try {
    const ctx = await requireBilling(request, "billing.manage", { write: true });
    const { user } = ctx;
    const org = user.organizationId;
    const parsed = subscribeSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: zodError(parsed.error) }, { status: 400 });
    const d = parsed.data;
    const { keyId } = razorpayKeys();

    const plan = await getPlan(d.planId);
    if (!plan.isActive) throw new Error("BAD_REQUEST: This plan is not available");
    const billing = await getBilling(org, true);
    if (isLive(billing.subscriptionStatus)) throw new Error("CONFLICT: Your company already has a subscription. Use Change plan instead.");
    const seats = await seatUsage(org);
    if (seats > plan.employeeLimit) throw new Error(`BAD_REQUEST: You have ${seats} active employees but the ${plan.name} plan allows ${plan.employeeLimit}. Choose a bigger plan or deactivate employees first.`);

    let isTrial = false;
    if (d.trial) {
      const t = await trialEligibility(org, user.email, billing);
      if (!t.eligible) throw new Error(`BAD_REQUEST: ${t.reason}`);
      isTrial = true;
    }
    const now = Date.now();
    // Trial: the mandate is authorized now and the first charge happens when the trial ends.
    // Cancelled but paid up: the replacement starts when the paid period ends, so nobody pays twice for the same days.
    const paidThrough = billing.subscriptionStatus === "cancelled" && billing.currentPeriodEnd && billing.currentPeriodEnd > now + 120_000 ? billing.currentPeriodEnd : null;
    const startAtMs = isTrial ? now + trialDays() * 86_400_000 : paidThrough;

    // Reuse an unfinished checkout for the same choice; otherwise cancel it so it can't be authorized later.
    if (billing.pendingSubscriptionId) {
      const prev = await subsCol().doc(billing.pendingSubscriptionId).get();
      const p = prev.data();
      const fresh = p && p.status === "created" && (p.createdAt as Timestamp | undefined)?.toMillis?.() && now - (p.createdAt as Timestamp).toMillis() < 20 * 3_600_000;
      if (p && fresh && p.planId === plan.planId && p.billingCycle === d.billingCycle && p.isTrial === isTrial) {
        return NextResponse.json(checkout(keyId, prev.id, plan.name, p.planAmount, d.billingCycle, isTrial, toMsOr(p.startAt), user, await companyName(org)));
      }
      if (p && p.status === "created") {
        await cancelSubscription(prev.id, false).catch(e => console.error("cancel stale checkout failed", e instanceof Error ? e.message : e));
        await prev.ref.set({ status: "cancelled", razorpayStatus: "cancelled", supersededAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      }
    }

    const { razorpayPlanId, amount } = await ensureRazorpayPlan(plan.planId, d.billingCycle);
    const sub = await createSubscription({
      planId: razorpayPlanId, totalCount: totalCountFor(d.billingCycle),
      ...(startAtMs ? { startAt: Math.floor(startAtMs / 1000) } : {}),
      expireBy: Math.floor((now + 2 * 86_400_000) / 1000),
      notes: { companyId: org, planId: plan.planId, billingCycle: d.billingCycle, trial: isTrial ? "yes" : "no" }
    });
    await subsCol().doc(sub.id).set({
      companyId: org, planId: plan.planId, billingCycle: d.billingCycle, razorpaySubscriptionId: sub.id, razorpayPlanId, planAmount: amount,
      status: "created", razorpayStatus: sub.status, isTrial, trialEndsAt: isTrial && startAtMs ? Timestamp.fromMillis(startAtMs) : null,
      startAt: startAtMs ? Timestamp.fromMillis(startAtMs) : null, currentPeriodStart: null, currentPeriodEnd: null, cancelAtCycleEnd: false,
      ownerKey: isTrial ? ownerKey(user.email) : null, shortUrl: sub.short_url || null,
      createdBy: user.uid, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp()
    });
    const name = await companyName(org);
    const compSnap = await companyBillingRef(org).get();
    await companyBillingRef(org).set({
      companyId: org, companyName: name, pendingSubscriptionId: sub.id, updatedAt: FieldValue.serverTimestamp(),
      ...(compSnap.exists ? {} : { subscriptionStatus: "none", trialUsed: false, createdAt: FieldValue.serverTimestamp() }),
      ...(compSnap.data()?.ownerId ? {} : { ownerId: user.uid })
    }, { merge: true });
    invalidateBilling(org);
    await billingAudit({ companyId: org, action: "subscription_created", previousPlan: billing.planId, newPlan: plan.planId, performedBy: user.uid, details: { subscriptionId: sub.id, billingCycle: d.billingCycle, trial: isTrial, amount } });
    await adminAudit(request, user, "billing.subscribe", { details: { planId: plan.planId, billingCycle: d.billingCycle, trial: isTrial, subscriptionId: sub.id } });
    return NextResponse.json(checkout(keyId, sub.id, plan.name, amount, d.billingCycle, isTrial, startAtMs, user, name), { status: 201 });
  } catch (e) { return errorResponse(e); }
}

const toMsOr = (v: unknown) => (v instanceof Timestamp ? v.toMillis() : null);
/** The only data Checkout needs. key_id is a public identifier; the key secret never leaves the server. */
function checkout(keyId: string, subscriptionId: string, planName: string, amount: number, cycle: string, isTrial: boolean, startAtMs: number | null, user: { email?: string; name?: string }, company: string) {
  return {
    keyId, subscriptionId, planName, amount, currency: "INR", billingCycle: cycle, isTrial,
    firstChargeAt: startAtMs, companyName: company, prefill: { name: user.name || "", email: user.email || "" }
  };
}
