import "server-only";
import { createHash, randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { adminAuth, db } from "@/lib/firebase/admin";
import type { UserContext } from "@/lib/monitoring/auth";
import { LIMITS, ipOf, rateLimit } from "@/lib/monitoring/rate-limit";
import { toMs } from "@/lib/monitoring/members";
import { type AdminContext, getCompany, notifyAdmins, requireAdminPerm } from "@/lib/admin/server";
import type { Permission } from "@/lib/admin/permissions";
import {
  type BillingCycle, type PlanConfig, type PlanId, type SubscriptionStatus, DEFAULT_PLANS, FREE_PLAN, FREE_PLAN_ID, PLAN_IDS, isLive, countsTowardSeats, evaluateAccess,
  liveReservations, mapRazorpayStatus, planForRazorpayId, priceOf, seatCheck, toPaise
} from "@/lib/billing/core";
import { type RzpPayment, type RzpSubscription, createPlan, fetchInvoice, fetchSubscription, cancelSubscription } from "@/lib/billing/razorpay";
import { accessPolicy, companyBillingRef, getBilling, invalidateBilling, toBilling } from "@/lib/billing/state";

export const plansCol = () => db.collection("subscription_plans");
export const subsCol = () => db.collection("company_subscriptions");
export const paymentsCol = () => db.collection("payment_history");
export const eventsCol = () => db.collection("billing_events");
export const billingAuditCol = () => db.collection("subscription_audit_logs");
const ts = (ms: number | null | undefined) => (ms ? Timestamp.fromMillis(ms) : null);
const sec = (v: number | null | undefined) => (typeof v === "number" && v > 0 ? v * 1000 : null);

// ---------- authorization ----------
/**
 * Company billing endpoints: signed-in admin of the company with the billing permission. The company is always the
 * caller's own organization (from verified claims), so one company can never read or change another's billing.
 * Billing routes are exempt from the subscription guard so a lapsed company can still pay.
 */
export async function requireBilling(request: NextRequest, need: Permission, opts: { write?: boolean } = {}): Promise<AdminContext> {
  return requireAdminPerm(request, need, { billingExempt: true, ...(opts.write ? { bucket: "billing" as const } : {}) });
}

/**
 * Platform (SaaS operator) Master Admin: custom claim `platformAdmin: true`, set only by scripts (set-claims.mjs,
 * create-master-admin.mjs). A master admin needn't belong to any organization, so organizationId may be "".
 */
export async function requirePlatformAdmin(request: NextRequest): Promise<UserContext> {
  rateLimit(`ip:${ipOf(request)}`, LIMITS.ip);
  const header = request.headers.get("authorization") || "";
  if (!header.startsWith("Bearer ")) throw new Error("UNAUTHORIZED");
  const decoded = await adminAuth.verifyIdToken(header.slice(7), true).catch(() => { throw new Error("UNAUTHORIZED"); });
  if (decoded.platformAdmin !== true) throw new Error("FORBIDDEN");
  rateLimit(`user:${decoded.uid}`, LIMITS.user);
  return {
    uid: decoded.uid, employeeId: String(decoded.employeeId || decoded.uid), organizationId: String(decoded.organizationId || ""), role: String(decoded.role || "platform_admin"),
    email: decoded.email, name: typeof decoded.name === "string" ? decoded.name : undefined, platformAdmin: true
  };
}

// ---------- plans ----------
function toPlan(id: PlanId, raw: FirebaseFirestore.DocumentData = {}): PlanConfig {
  const d = DEFAULT_PLANS[id];
  const n = (v: unknown, def: number) => (typeof v === "number" && Number.isFinite(v) ? v : def);
  const s = (v: unknown) => (typeof v === "string" && v ? v : null);
  return {
    planId: id, name: typeof raw.name === "string" && raw.name ? raw.name : d.name, description: typeof raw.description === "string" ? raw.description : d.description,
    monthlyPrice: n(raw.monthlyPrice, d.monthlyPrice), yearlyPrice: n(raw.yearlyPrice, d.yearlyPrice), employeeLimit: n(raw.employeeLimit, d.employeeLimit),
    features: Array.isArray(raw.features) ? raw.features.filter((f: unknown): f is string => typeof f === "string") : d.features,
    isActive: raw.isActive !== false, sortOrder: n(raw.sortOrder, d.sortOrder),
    monthlyRazorpayPlanId: s(raw.monthlyRazorpayPlanId), yearlyRazorpayPlanId: s(raw.yearlyRazorpayPlanId),
    monthlyRazorpayPlanAmount: typeof raw.monthlyRazorpayPlanAmount === "number" ? raw.monthlyRazorpayPlanAmount : null,
    yearlyRazorpayPlanAmount: typeof raw.yearlyRazorpayPlanAmount === "number" ? raw.yearlyRazorpayPlanAmount : null,
    razorpayPlanIds: raw.razorpayPlanIds && typeof raw.razorpayPlanIds === "object" ? raw.razorpayPlanIds : {}
  };
}

let plansCache: { at: number; value: PlanConfig[] } | null = null;
export const invalidatePlans = () => { plansCache = null; };
/** All plans (seeded from DEFAULT_PLANS on first use), sorted. Cached 30 s per instance. */
export async function getPlans(fresh = false): Promise<PlanConfig[]> {
  if (!fresh && plansCache && Date.now() - plansCache.at < 30_000) return plansCache.value;
  const snaps = await db.getAll(...PLAN_IDS.map(id => plansCol().doc(id)));
  const missing = snaps.filter(s => !s.exists);
  if (missing.length) {
    await Promise.all(missing.map(s => {
      const id = s.id as PlanId, d = DEFAULT_PLANS[id];
      return s.ref.create({ planId: id, ...d, isActive: true, monthlyRazorpayPlanId: null, yearlyRazorpayPlanId: null, razorpayPlanIds: {}, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() })
        .catch((e: { code?: number }) => { if (e.code !== 6) throw e; });
    }));
  }
  const value = snaps.map(s => toPlan(s.id as PlanId, s.data())).sort((a, b) => a.sortOrder - b.sortOrder);
  plansCache = { at: Date.now(), value };
  return value;
}
export async function getPlan(id: string) {
  const p = (await getPlans()).find(x => x.planId === id);
  if (!p) throw new Error("BAD_REQUEST: Unknown plan");
  return p;
}
/** What the browser may see of a plan (no Razorpay plan IDs). */
export const publicPlan = (p: PlanConfig) => ({ planId: p.planId, name: p.name, description: p.description, monthlyPrice: p.monthlyPrice, yearlyPrice: p.yearlyPrice, employeeLimit: p.employeeLimit, features: p.features, isActive: p.isActive });

/**
 * The Razorpay plan for a plan + cycle at its current price. Razorpay plans are immutable, so one is created only
 * when none exists for the current amount; a short Firestore lock stops two requests from creating duplicates.
 */
export async function ensureRazorpayPlan(planId: PlanId, cycle: BillingCycle): Promise<{ razorpayPlanId: string; amount: number }> {
  const ref = plansCol().doc(planId);
  const idKey = `${cycle}RazorpayPlanId`, amountKey = `${cycle}RazorpayPlanAmount`, lockKey = `${cycle}PlanLockUntil`;
  for (let attempt = 0; attempt < 8; attempt++) {
    const plan = toPlan(planId, (await ref.get()).data());
    const amount = toPaise(priceOf(plan, cycle));
    const existing = cycle === "monthly" ? plan.monthlyRazorpayPlanId : plan.yearlyRazorpayPlanId;
    const existingAmount = cycle === "monthly" ? plan.monthlyRazorpayPlanAmount : plan.yearlyRazorpayPlanAmount;
    if (existing && existingAmount === amount) return { razorpayPlanId: existing, amount };
    if (amount < 100) throw new Error("BAD_REQUEST: Plan price must be at least ₹1");
    const claimed = await db.runTransaction(async tx => {
      const d = (await tx.get(ref)).data() || {};
      if (d[idKey] && d[amountKey] === amount) return false;
      if (typeof d[lockKey] === "number" && d[lockKey] > Date.now()) return false;
      tx.set(ref, { [lockKey]: Date.now() + 30_000 }, { merge: true });
      return true;
    });
    if (!claimed) { await new Promise(r => setTimeout(r, 1500)); continue; }
    try {
      const created = await createPlan({ period: cycle, name: `${plan.name} (${cycle})`, amount, description: `${plan.name} plan, up to ${plan.employeeLimit} employees, billed ${cycle}`, notes: { planId, cycle } });
      await ref.set({ [idKey]: created.id, [amountKey]: amount, razorpayPlanIds: { [created.id]: { cycle, amount } }, [lockKey]: FieldValue.delete(), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      invalidatePlans();
      return { razorpayPlanId: created.id, amount };
    } catch (e) {
      await ref.set({ [lockKey]: FieldValue.delete() }, { merge: true }).catch(() => {});
      throw e;
    }
  }
  throw new Error("CONFLICT: The plan is being set up. Try again in a few seconds.");
}

// ---------- seats (employee limit) ----------
const employeesOf = (org: string) => db.collection("employees").where("organizationId", "==", org);
export async function seatUsage(org: string) {
  const snap = await employeesOf(org).select("role", "active", "deleted").get();
  return snap.docs.filter(d => countsTowardSeats(d.data() as { role: string; active?: boolean; deleted?: boolean })).length;
}

/**
 * Reserves one seat before an account is created or reactivated. Runs in a transaction that reads the company
 * document and the organization's accounts and writes a short-lived reservation to the company document, so
 * concurrent requests serialize on that document and can't exceed the limit together. Call releaseSeat() once the
 * account document is written (or creation failed). Returns null when no limit applies.
 */
export async function reserveSeat(org: string): Promise<string | null> {
  const ref = companyBillingRef(org);
  const result = await db.runTransaction(async tx => {
    const [comp, emps] = await Promise.all([tx.get(ref), tx.get(employeesOf(org).select("role", "active", "deleted"))]);
    const billing = toBilling(org, comp.data());
    const policy = accessPolicy(billing);
    const now = Date.now();
    // How the subscription itself stands, before the rollout switch (BILLING_ENFORCEMENT) is applied.
    const strict = evaluateAccess(billing, now, { ...policy, enforcement: "on" });
    if (!strict.canAddEmployees) {
      if (policy.enforcement === "on") return { error: strict.allowed ? "Your subscription is cancelled, so new employees can't be added. Subscribe again to add employees." : `Employees can't be added: ${strict.reason}` };
      return { id: null };
    }
    const pending = (comp.data()?.pendingSeats || {}) as Record<string, unknown>;
    const live = liveReservations(pending, now);
    const used = emps.docs.filter(d => countsTowardSeats(d.data() as { role: string })).length;
    const check = seatCheck(used, live.length, billing.employeeLimit);
    if (!check.ok) return { error: `Your plan allows ${billing.employeeLimit} employees and ${used} are active${live.length ? ` (${live.length} being added)` : ""}. Upgrade your plan or deactivate an employee first.`, limit: true, used };
    const id = randomUUID();
    const expired = Object.keys(pending).filter(k => !live.includes(k));
    tx.set(ref, { pendingSeats: { [id]: now + 120_000, ...Object.fromEntries(expired.map(k => [k, FieldValue.delete()])) } }, { merge: true });
    return { id };
  });
  if ("error" in result && result.error) {
    if ("limit" in result && result.limit) {
      await notifyAdmins(org, [{ key: `limit_${new Date().toISOString().slice(0, 10)}`, n: { type: "billing", title: "Employee limit reached", body: result.error, link: "/admin/billing" } }]);
    }
    throw new Error(`SEAT_LIMIT: ${result.error}`);
  }
  return (result as { id: string | null }).id;
}
export async function releaseSeat(org: string, id: string | null) {
  if (!id) return;
  await companyBillingRef(org).update({ [`pendingSeats.${id}`]: FieldValue.delete() }).catch(e => console.error("seat release failed", e));
}

// ---------- audit ----------
export async function billingAudit(entry: { companyId: string; action: string; previousPlan?: string | null; newPlan?: string | null; performedBy: string; details?: Record<string, unknown> }) {
  await billingAuditCol().add({
    companyId: entry.companyId, action: entry.action, previousPlan: entry.previousPlan ?? null, newPlan: entry.newPlan ?? null,
    performedBy: entry.performedBy, details: entry.details || {}, timestamp: FieldValue.serverTimestamp()
  }).catch(e => console.error("billing audit failed", e));
}

// ---------- notifications ----------
/** Billing alert to the company's admins. `key` makes it idempotent (repeated webhook deliveries never duplicate). */
export async function billingNotify(org: string, key: string, title: string, body: string) {
  await notifyAdmins(org, [{ key: `bill_${key}`, n: { type: "billing", title, body, link: "/admin/billing" } }]);
}
const fmtDate = (ms: number | null) => (ms ? new Date(ms).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: process.env.ORG_TIMEZONE || "Asia/Kolkata" }) : "—");
const rupees = (paise: number | null | undefined) => (typeof paise === "number" ? `₹${(paise / 100).toLocaleString("en-IN")}` : "");

// ---------- subscription sync ----------
export type ApplyResult = {
  companyId: string; subscriptionId: string; isCurrent: boolean; prevStatus: SubscriptionStatus | null; status: SubscriptionStatus;
  prevPlanId: string | null; planId: string | null; isTrial: boolean; replacedSubscriptionId: string | null; replacedStatus: SubscriptionStatus | null;
  currentStart: number | null; currentEnd: number | null; trialEndsAt: number | null;
};

/**
 * Applies a Razorpay subscription entity (fetched from Razorpay or taken from a signature-verified webhook) to
 * `company_subscriptions` and, when it is the company's current subscription, to `companies`. This is the only path
 * that changes subscription status; nothing the browser sends can. Returns null for subscriptions this app didn't create.
 */
export async function applySubscriptionEntity(sub: RzpSubscription, performedBy: string): Promise<ApplyResult | null> {
  const plans = await getPlans();
  const match = planForRazorpayId(plans, sub.plan_id);
  const subRef = subsCol().doc(sub.id);
  const now = Date.now();
  const result = await db.runTransaction(async tx => {
    const subSnap = await tx.get(subRef);
    if (!subSnap.exists) return null;
    const s = subSnap.data()!;
    const companyId = String(s.companyId);
    const compRef = companyBillingRef(companyId);
    const comp = toBilling(companyId, (await tx.get(compRef)).data());
    const isTrial = s.isTrial === true;
    const startAt = sec(sub.start_at);
    const status = mapRazorpayStatus(sub.status, { isTrial, startAtMs: startAt, now });
    const prevStatus = (s.status as SubscriptionStatus) || null;
    const planId = match?.plan.planId ?? (s.planId as string) ?? null;
    const cycle: BillingCycle | null = match?.cycle ?? (s.billingCycle as BillingCycle) ?? null;
    const planAmount = match?.amount ?? (typeof s.planAmount === "number" ? s.planAmount : null);
    const currentStart = sec(sub.current_start), currentEnd = sec(sub.current_end);
    const trialEndsAt = isTrial ? startAt : null;

    tx.set(subRef, {
      status, razorpayStatus: sub.status, planId, billingCycle: cycle, razorpayPlanId: sub.plan_id, planAmount,
      startAt: ts(startAt), currentPeriodStart: ts(currentStart), currentPeriodEnd: ts(currentEnd), chargeAt: ts(sec(sub.charge_at)), endedAt: ts(sec(sub.ended_at)),
      paidCount: sub.paid_count ?? 0, authAttempts: sub.auth_attempts ?? 0, hasScheduledChanges: !!sub.has_scheduled_changes, changeScheduledAt: ts(sec(sub.change_scheduled_at)),
      razorpayCustomerId: sub.customer_id || null, ...(status === "cancelled" ? { cancelledAt: s.cancelledAt || FieldValue.serverTimestamp() } : {}),
      lastSyncedBy: performedBy, updatedAt: FieldValue.serverTimestamp()
    }, { merge: true });

    // A checkout subscription replaces the current one only once the customer has authorized it.
    const authorized = !["created", "expired"].includes(status);
    const promote = comp.pendingSubscriptionId === sub.id && authorized;
    const isCurrent = comp.razorpaySubscriptionId === sub.id || promote;
    let replacedSubscriptionId: string | null = null;
    if (promote && comp.razorpaySubscriptionId && comp.razorpaySubscriptionId !== sub.id) replacedSubscriptionId = comp.razorpaySubscriptionId;

    if (isCurrent) {
      const plan = plans.find(p => p.planId === planId);
      tx.set(compRef, {
        companyId, razorpaySubscriptionId: sub.id, ...(promote ? { pendingSubscriptionId: null } : {}),
        planId, billingCycle: cycle, planAmount, employeeLimit: plan?.employeeLimit ?? comp.employeeLimit, subscriptionStatus: status,
        currentPeriodStart: ts(currentStart), currentPeriodEnd: ts(currentEnd), nextChargeAt: ts(sec(sub.charge_at)), startAt: ts(startAt), trialEndsAt: ts(trialEndsAt),
        pendingSince: status === "pending" ? (comp.subscriptionStatus === "pending" && comp.pendingSince ? ts(comp.pendingSince) : FieldValue.serverTimestamp()) : null,
        ...(sub.customer_id ? { razorpayCustomerId: sub.customer_id } : {}),
        ...(isTrial && authorized ? { trialUsed: true } : {}),
        ...(!sub.has_scheduled_changes ? { pendingChange: null } : {}),
        ...(status === "cancelled" || status === "completed" ? { cancelAtCycleEnd: false } : {}),
        updatedAt: FieldValue.serverTimestamp()
      }, { merge: true });
      if (isTrial && authorized && typeof s.ownerKey === "string" && s.ownerKey) tx.set(db.collection("trial_registry").doc(s.ownerKey), { companyId, subscriptionId: sub.id, at: FieldValue.serverTimestamp() }, { merge: true });
    } else if (comp.pendingSubscriptionId === sub.id && status === "expired") {
      tx.set(compRef, { pendingSubscriptionId: null, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    }
    const prevPlanId = isCurrent ? comp.planId : ((s.planId as string) ?? null);
    return { companyId, subscriptionId: sub.id, isCurrent, prevStatus: isCurrent && promote ? comp.subscriptionStatus : prevStatus, status, prevPlanId, planId, isTrial, replacedSubscriptionId, replacedStatus: null as SubscriptionStatus | null, currentStart, currentEnd, trialEndsAt } satisfies ApplyResult;
  });
  if (!result) return null;
  invalidateBilling(result.companyId);

  if (result.prevStatus !== result.status) await billingAudit({ companyId: result.companyId, action: "status_change", previousPlan: result.prevPlanId, newPlan: result.planId, performedBy, details: { subscriptionId: sub.id, from: result.prevStatus, to: result.status } });
  if (result.prevPlanId && result.planId && result.prevPlanId !== result.planId) await billingAudit({ companyId: result.companyId, action: "plan_change_applied", previousPlan: result.prevPlanId, newPlan: result.planId, performedBy, details: { subscriptionId: sub.id } });

  // The replaced subscription (e.g. a halted one) must stop billing now that the new one is authorized.
  if (result.replacedSubscriptionId) {
    const old = await subsCol().doc(result.replacedSubscriptionId).get();
    const oldStatus = (old.data()?.status as SubscriptionStatus) || null;
    result.replacedStatus = oldStatus;
    if (oldStatus && ["halted", "pending", "authenticated", "created", "paused"].includes(oldStatus)) {
      await cancelSubscription(result.replacedSubscriptionId, false).catch(e => console.error("cancel replaced subscription failed", e instanceof Error ? e.message : e));
      await billingAudit({ companyId: result.companyId, action: "subscription_replaced", previousPlan: old.data()?.planId ?? null, newPlan: result.planId, performedBy, details: { oldSubscriptionId: result.replacedSubscriptionId, newSubscriptionId: sub.id } });
    }
  }
  return result;
}

/** Fetches a subscription from Razorpay and applies it (used after checkout, by "Refresh status" and as a webhook fallback). */
export async function reconcileSubscription(subscriptionId: string, performedBy: string) {
  const sub = await fetchSubscription(subscriptionId);
  return applySubscriptionEntity(sub, performedBy);
}

/** Notifications for a status transition. Keys include the billing period, so a repeat delivery never duplicates. */
export async function notifyTransition(r: ApplyResult) {
  if (!r.isCurrent || r.prevStatus === r.status) return;
  const k = `${r.subscriptionId}_${r.currentStart || 0}`;
  const billing = await getBilling(r.companyId, true);
  const plan = billing.planId ? (await getPlans()).find(p => p.planId === billing.planId) : null;
  const name = plan?.name || "your";
  switch (r.status) {
    case "trialing": return billingNotify(r.companyId, `trial_${r.subscriptionId}`, "Free trial started", `Your ${name} trial runs until ${fmtDate(r.trialEndsAt)}. The first charge of ${rupees(billing.planAmount)} is scheduled for that date through the payment method you authorized. Cancel before then to avoid it.`);
    case "active": return billingNotify(r.companyId, `active_${k}`, "Subscription active", `Your ${name} plan is active${r.currentEnd ? ` until ${fmtDate(r.currentEnd)}, renewing automatically` : ""}.`);
    case "pending": return billingNotify(r.companyId, `pending_${k}`, "Payment failed", "A recurring payment failed. Razorpay will retry automatically. Make sure your card / UPI mandate is valid and funded; access continues during the grace period.");
    case "halted": return billingNotify(r.companyId, `halted_${k}`, "Subscription halted", "Payments failed repeatedly, so the subscription is halted and paid features are restricted. Open Billing to start a new subscription.");
    case "cancelled": return billingNotify(r.companyId, `cancelled_${r.subscriptionId}`, "Subscription cancelled", billing.currentPeriodEnd && billing.currentPeriodEnd > Date.now() ? `Access continues until ${fmtDate(billing.currentPeriodEnd)}. Your data is kept.` : "Your subscription is cancelled. Your data is kept; subscribe again any time.");
    case "paused": return billingNotify(r.companyId, `paused_${k}`, "Subscription paused", "Your subscription is paused. Resume it from Billing.");
    case "completed": return billingNotify(r.companyId, `completed_${r.subscriptionId}`, "Subscription completed", "All billing cycles are complete. Subscribe again to keep using paid features.");
  }
}

// ---------- payments ----------
/** Records a payment. Payment records are immutable except status reconciliation by trusted server code. */
export async function recordPayment(companyId: string, subscriptionId: string, p: RzpPayment, status?: string) {
  const ref = paymentsCol().doc(p.id);
  const doc = {
    companyId, razorpayPaymentId: p.id, razorpaySubscriptionId: subscriptionId, amount: p.amount, currency: p.currency || "INR",
    status: status || p.status, method: p.method || null, invoiceId: p.invoice_id || null, errorDescription: p.error_description || null,
    paymentDate: Timestamp.fromMillis((p.created_at || Math.floor(Date.now() / 1000)) * 1000), createdAt: FieldValue.serverTimestamp()
  };
  try { await ref.create(doc); return true; }
  catch (e) {
    if ((e as { code?: number }).code !== 6) throw e;
    const cur = (await ref.get()).data();
    if (cur && cur.companyId === companyId && cur.status !== doc.status) await ref.update({ status: doc.status, errorDescription: doc.errorDescription, reconciledAt: FieldValue.serverTimestamp() });
    return false;
  }
}

// ---------- webhook ----------
type WebhookBody = { event?: string; payload?: { subscription?: { entity?: RzpSubscription }; payment?: { entity?: RzpPayment } } };

/** Handles one verified webhook event. Throws on failure so the caller records it and Razorpay retries. */
export async function processWebhookEvent(body: WebhookBody): Promise<{ status: "processed" | "ignored"; companyId?: string; subscriptionId?: string; paymentId?: string; note?: string }> {
  const type = body.event || "";
  const subEntity = body.payload?.subscription?.entity;
  const pay = body.payload?.payment?.entity;

  if (type.startsWith("subscription.") && subEntity?.id) {
    // Events can arrive out of order: apply Razorpay's current state, falling back to the (verified) payload.
    const sub = await fetchSubscription(subEntity.id).catch(() => subEntity);
    const r = await applySubscriptionEntity(sub, `webhook:${type}`);
    if (!r) return { status: "ignored", subscriptionId: subEntity.id, note: "Subscription not created by this app" };
    if (type === "subscription.charged" && pay?.id) {
      const created = await recordPayment(r.companyId, sub.id, pay, pay.status === "captured" ? "captured" : pay.status);
      if (created) await billingNotify(r.companyId, `paid_${pay.id}`, "Payment successful", `${rupees(pay.amount)} was charged for your subscription.${r.currentEnd ? ` Next renewal: ${fmtDate(sec(sub.charge_at) || r.currentEnd)}.` : ""}`);
      await companyBillingRef(r.companyId).set({ lastPaymentAt: FieldValue.serverTimestamp() }, { merge: true });
    }
    await notifyTransition(r);
    return { status: "processed", companyId: r.companyId, subscriptionId: sub.id, paymentId: pay?.id };
  }

  if (type === "payment.failed" && pay?.id) {
    let subscriptionId = pay.subscription_id || null;
    if (!subscriptionId && pay.invoice_id) subscriptionId = (await fetchInvoice(pay.invoice_id).catch(() => null))?.subscription_id || null;
    if (!subscriptionId) return { status: "ignored", paymentId: pay.id, note: "Not a subscription payment" };
    const s = await subsCol().doc(subscriptionId).get();
    if (!s.exists) return { status: "ignored", paymentId: pay.id, subscriptionId, note: "Subscription not created by this app" };
    const companyId = String(s.data()!.companyId);
    await recordPayment(companyId, subscriptionId, pay, "failed");
    await companyBillingRef(companyId).set({ lastPaymentFailedAt: FieldValue.serverTimestamp() }, { merge: true });
    invalidateBilling(companyId);
    await billingNotify(companyId, `payfail_${pay.id}`, "Payment failed", `A payment of ${rupees(pay.amount)} failed${pay.error_description ? `: ${pay.error_description}` : ""}. Check your payment method; Razorpay retries recurring charges automatically.`);
    return { status: "processed", companyId, subscriptionId, paymentId: pay.id };
  }
  return { status: "ignored", note: `Event ${type} not handled` };
}

// ---------- time-based alerts ----------
const lastAlertRun = new Map<string, number>();
/** Trial ending soon, renewal approaching and expiry alerts. Idempotent keys; throttled to every 10 minutes per company. */
export async function syncBillingAlerts(org: string) {
  if (Date.now() - (lastAlertRun.get(org) || 0) < 600_000) return;
  lastAlertRun.set(org, Date.now());
  const b = await getBilling(org, true);
  const now = Date.now(), DAY = 86_400_000;
  if (b.subscriptionStatus === "free_trial" && b.trialEndsAt) {
    if (b.trialEndsAt > now && b.trialEndsAt - now <= 2 * DAY)
      await billingNotify(org, `freeend_${b.trialEndsAt}`, "Free plan ending soon", `Your free plan ends on ${fmtDate(b.trialEndsAt)}. Choose a paid plan to keep using the CRM without interruption.`);
    if (b.trialEndsAt <= now)
      await billingNotify(org, `freeexpired_${b.trialEndsAt}`, "Free plan ended", "Your free 7-day plan has ended. Your data is kept; choose a paid plan to restore access.");
  }
  if (!b.razorpaySubscriptionId) return;
  const access = evaluateAccess(b, now, accessPolicy(b));
  if (b.subscriptionStatus === "trialing" && b.trialEndsAt && b.trialEndsAt > now && b.trialEndsAt - now <= 2 * DAY)
    await billingNotify(org, `trialend_${b.razorpaySubscriptionId}`, "Trial ending soon", `Your free trial ends on ${fmtDate(b.trialEndsAt)}. The first charge of ${rupees(b.planAmount)} happens then automatically.`);
  if (b.subscriptionStatus === "active" && !b.cancelAtCycleEnd && b.nextChargeAt && b.nextChargeAt > now && b.nextChargeAt - now <= 3 * DAY)
    await billingNotify(org, `renew_${b.razorpaySubscriptionId}_${b.nextChargeAt}`, "Renewal approaching", `Your subscription renews on ${fmtDate(b.nextChargeAt)} for ${rupees(b.planAmount)}.`);
  if (access.effectiveStatus === "expired" && b.subscriptionStatus === "cancelled")
    await billingNotify(org, `expired_${b.razorpaySubscriptionId}`, "Subscription expired", "Your paid period has ended. Your data is kept; subscribe again to restore access.");
}

// ---------- free plan (₹0, no Razorpay) ----------
/** Employee limit while on the free plan (default 5, BILLING_FREE_EMPLOYEE_LIMIT). */
export const freeEmployeeLimit = () => Math.min(1000, Math.max(1, Number(process.env.BILLING_FREE_EMPLOYEE_LIMIT) || 5));
/** The ₹0 plan as shown on pricing pages. */
export const freePlan = () => ({ planId: FREE_PLAN_ID, ...FREE_PLAN, monthlyPrice: 0, yearlyPrice: 0, employeeLimit: freeEmployeeLimit(), days: trialDays(), isActive: trialEnabled() });

/**
 * Starts the free plan: no payment, no Razorpay. Allowed once per company and per owner (same rules as trials), only
 * when the company has never had a paid subscription. Runs in a transaction so a double click can't start it twice.
 */
export async function startFreePlan(org: string, user: { uid: string; email?: string }) {
  const billing = await getBilling(org, true);
  const t = await trialEligibility(org, user.email, billing);
  if (!t.eligible) throw new Error(`CONFLICT: ${t.reason}`);
  const seats = await seatUsage(org);
  if (seats > freeEmployeeLimit()) throw new Error(`BAD_REQUEST: You have ${seats} active employees; the free plan allows ${freeEmployeeLimit()}. Choose a paid plan instead.`);
  const now = Date.now(), end = now + trialDays() * 86_400_000;
  const key = ownerKey(user.email);
  await db.runTransaction(async tx => {
    const ref = companyBillingRef(org);
    const cur = toBilling(org, (await tx.get(ref)).data());
    const reg = key ? await tx.get(trialRegistryRef(key)) : null;
    if (cur.trialUsed || cur.razorpaySubscriptionId || isLive(cur.subscriptionStatus)) throw new Error("CONFLICT: This company has already used its free plan or has a subscription.");
    if (reg?.exists && reg.data()?.companyId !== org) throw new Error("CONFLICT: A free plan was already used with this account.");
    tx.set(ref, {
      companyId: org, subscriptionStatus: "free_trial", planId: FREE_PLAN_ID, billingCycle: null, planAmount: 0, employeeLimit: freeEmployeeLimit(),
      trialEndsAt: Timestamp.fromMillis(end), trialUsed: true, currentPeriodStart: Timestamp.fromMillis(now), currentPeriodEnd: Timestamp.fromMillis(end),
      nextChargeAt: null, cancelAtCycleEnd: false, pendingSince: null, updatedAt: FieldValue.serverTimestamp(), ...(cur.ownerId ? {} : { ownerId: user.uid })
    }, { merge: true });
    if (key) tx.set(trialRegistryRef(key), { companyId: org, usedAt: FieldValue.serverTimestamp(), kind: "free_plan" }, { merge: true });
  });
  invalidateBilling(org);
  await billingAudit({ companyId: org, action: "free_plan_started", previousPlan: billing.planId, newPlan: FREE_PLAN_ID, performedBy: user.uid, details: { endsAt: end } });
  await billingNotify(org, `freestart_${org}`, "Free plan started", `Your free plan runs until ${fmtDate(end)}. Choose a paid plan before then to keep access.`);
  return { trialEndsAt: end };
}

// ---------- trial eligibility ----------
export const trialDays = () => Math.min(30, Math.max(1, Number(process.env.BILLING_TRIAL_DAYS) || 7));
export const trialEnabled = () => process.env.BILLING_TRIAL_ENABLED !== "false";
/** One free trial per company and per owner identity (hashed email), so a new organization by the same owner gets none. */
export const ownerKey = (email: string | undefined) => (email ? createHash("sha256").update(email.trim().toLowerCase()).digest("hex") : null);
export const trialRegistryRef = (key: string) => db.collection("trial_registry").doc(key);
export async function trialEligibility(org: string, email: string | undefined, billing: { trialUsed: boolean; razorpaySubscriptionId: string | null }) {
  if (!trialEnabled()) return { eligible: false, reason: "The free plan is not offered right now." };
  if (billing.trialUsed) return { eligible: false, reason: "This company has already used its free 7-day plan." };
  if (billing.razorpaySubscriptionId) return { eligible: false, reason: "The free plan is only for companies that haven't subscribed before." };
  const key = ownerKey(email);
  if (key) {
    const reg = await trialRegistryRef(key).get();
    if (reg.exists && reg.data()?.companyId !== org) return { eligible: false, reason: "A free plan was already used with this account." };
  }
  return { eligible: true, reason: null as string | null };
}

// ---------- rows for the UI ----------
export function toSubRow(d: FirebaseFirestore.DocumentSnapshot) {
  const x = d.data() || {};
  return {
    id: d.id, companyId: x.companyId, planId: x.planId || null, billingCycle: x.billingCycle || null, status: x.status || "created", razorpayStatus: x.razorpayStatus || null,
    planAmount: typeof x.planAmount === "number" ? x.planAmount : null, isTrial: x.isTrial === true, trialEndsAt: toMs(x.trialEndsAt),
    startAt: toMs(x.startAt), currentPeriodStart: toMs(x.currentPeriodStart), currentPeriodEnd: toMs(x.currentPeriodEnd), chargeAt: toMs(x.chargeAt),
    cancelAtCycleEnd: x.cancelAtCycleEnd === true, paidCount: x.paidCount || 0, createdAt: toMs(x.createdAt), updatedAt: toMs(x.updatedAt), shortUrl: x.shortUrl || null
  };
}
export function toPaymentRow(d: FirebaseFirestore.DocumentSnapshot) {
  const x = d.data() || {};
  return {
    id: d.id, companyId: x.companyId, razorpayPaymentId: x.razorpayPaymentId, razorpaySubscriptionId: x.razorpaySubscriptionId, amount: x.amount, currency: x.currency,
    status: x.status, method: x.method || null, invoiceId: x.invoiceId || null, errorDescription: x.errorDescription || null, paymentDate: toMs(x.paymentDate)
  };
}
export function toAuditRow(d: FirebaseFirestore.DocumentSnapshot) {
  const x = d.data() || {};
  return { id: d.id, companyId: x.companyId, action: x.action, previousPlan: x.previousPlan || null, newPlan: x.newPlan || null, performedBy: x.performedBy, details: x.details || {}, timestamp: toMs(x.timestamp) };
}

/** Company display name from System Settings (falls back to the organization ID). */
export async function companyName(org: string) {
  return (await getCompany(org)).company.name || org;
}

export { toMs };
