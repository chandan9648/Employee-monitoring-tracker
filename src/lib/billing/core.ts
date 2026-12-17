// Subscription rules shared by the billing API, the webhook and the access guard.
// Pure (no Firebase, no Next.js, relative imports only) so it runs under `node --test`.
import { createHmac, timingSafeEqual } from "node:crypto";

// ---------- plans ----------
export const BILLING_CYCLES = ["monthly", "yearly"] as const;
export type BillingCycle = (typeof BILLING_CYCLES)[number];
export const PLAN_IDS = ["starter", "growth", "business"] as const;
export type PlanId = (typeof PLAN_IDS)[number];

/** A plan as configured by the platform (prices in whole rupees). Razorpay plan IDs are filled lazily. */
export type PlanConfig = {
  planId: PlanId;
  name: string;
  description: string;
  monthlyPrice: number;
  yearlyPrice: number;
  employeeLimit: number;
  features: string[];
  isActive: boolean;
  sortOrder: number;
  monthlyRazorpayPlanId: string | null;
  yearlyRazorpayPlanId: string | null;
  /** Amount (paise) the stored Razorpay plan charges; a price change makes it stale and a new Razorpay plan is created. */
  monthlyRazorpayPlanAmount: number | null;
  yearlyRazorpayPlanAmount: number | null;
  /** Every Razorpay plan ever used for this plan (old prices included), so webhooks for older subscriptions still map. */
  razorpayPlanIds: Record<string, { cycle: BillingCycle; amount: number }>;
};

/** Seed values, used when `subscription_plans/{planId}` does not exist yet. Yearly = 10 × monthly (2 months free). */
export const DEFAULT_PLANS: Record<PlanId, Pick<PlanConfig, "name" | "description" | "monthlyPrice" | "yearlyPrice" | "employeeLimit" | "features" | "sortOrder">> = {
  starter: { name: "Starter", description: "For small teams getting started.", monthlyPrice: 499, yearlyPrice: 4990, employeeLimit: 5, sortOrder: 1,
    features: ["Up to 5 employees", "Live monitoring & activity", "Attendance, breaks & leave", "Reports & exports"] },
  growth: { name: "Growth", description: "For growing teams that need more seats.", monthlyPrice: 999, yearlyPrice: 9990, employeeLimit: 15, sortOrder: 2,
    features: ["Up to 15 employees", "Everything in Starter", "Task & performance analytics", "Departments & shifts"] },
  business: { name: "Business", description: "For established companies.", monthlyPrice: 1999, yearlyPrice: 19990, employeeLimit: 40, sortOrder: 3,
    features: ["Up to 40 employees", "Everything in Growth", "Office GPS verification", "Priority support"] }
};

/**
 * The ₹0 plan: a one-time free period (default 7 days) activated by our server, with no Razorpay subscription and no
 * payment details. Paid plans have no trial; they are paid at checkout. One free period per company and owner.
 */
export const FREE_PLAN_ID = "free";
export const FREE_PLAN = {
  name: "Free Trial", description: "Try everything free for 7 days. No payment details needed.",
  features: ["All features for 7 days", "Attendance, GPS & monitoring", "Tasks, leave & reports", "No card or UPI needed"]
};

export const isPlanId = (v: unknown): v is PlanId => typeof v === "string" && (PLAN_IDS as readonly string[]).includes(v);
export const isCycle = (v: unknown): v is BillingCycle => v === "monthly" || v === "yearly";
export const priceOf = (p: Pick<PlanConfig, "monthlyPrice" | "yearlyPrice">, cycle: BillingCycle) => (cycle === "yearly" ? p.yearlyPrice : p.monthlyPrice);
/** Rupees to paise (Razorpay amounts are integers in the smallest unit). */
export const toPaise = (rupees: number) => Math.round(rupees * 100);
/** Billing cycles Razorpay will charge before the subscription completes (≈10 years). */
export const totalCountFor = (cycle: BillingCycle) => (cycle === "yearly" ? 10 : 120);

/** Finds which plan/cycle a Razorpay plan_id belongs to (current or historical). */
export function planForRazorpayId(plans: PlanConfig[], razorpayPlanId: string | null | undefined): { plan: PlanConfig; cycle: BillingCycle; amount: number | null } | null {
  if (!razorpayPlanId) return null;
  for (const plan of plans) {
    if (plan.monthlyRazorpayPlanId === razorpayPlanId) return { plan, cycle: "monthly", amount: plan.monthlyRazorpayPlanAmount };
    if (plan.yearlyRazorpayPlanId === razorpayPlanId) return { plan, cycle: "yearly", amount: plan.yearlyRazorpayPlanAmount };
    const old = plan.razorpayPlanIds?.[razorpayPlanId];
    if (old) return { plan, cycle: old.cycle, amount: old.amount };
  }
  return null;
}

// ---------- subscription status ----------
/** Razorpay subscription states (https://razorpay.com/docs/payments/subscriptions/states/). */
export type RazorpayStatus = "created" | "authenticated" | "active" | "pending" | "halted" | "cancelled" | "completed" | "expired" | "paused";
/**
 * Internal state stored on `companies/{id}.subscriptionStatus`.
 * `none` = never subscribed; `free_trial` = on the ₹0 plan until trialEndsAt (no Razorpay involved); `trialing` = mandate authorized, first charge scheduled at trial end;
 * `authenticated` = mandate authorized, first charge not taken yet (non-trial).
 */
export type SubscriptionStatus = "none" | "free_trial" | "created" | "trialing" | "authenticated" | "active" | "pending" | "halted" | "cancelled" | "paused" | "completed" | "expired";

export function mapRazorpayStatus(status: string, opts: { isTrial: boolean; startAtMs: number | null; now: number }): SubscriptionStatus {
  switch (status) {
    case "authenticated": return opts.isTrial && opts.startAtMs !== null && opts.startAtMs > opts.now ? "trialing" : "authenticated";
    case "created": case "active": case "pending": case "halted": case "cancelled": case "completed": case "expired": case "paused": return status;
    default: return "created";
  }
}

/** States in which the subscription is (or is about to be) billing: a second subscription must not be created. */
export const LIVE_STATUSES: SubscriptionStatus[] = ["trialing", "authenticated", "active", "pending", "paused"];
export const isLive = (s: SubscriptionStatus) => LIVE_STATUSES.includes(s);

// ---------- access policy ----------
export type AccessPolicy = {
  /** "off" lets every company in (legacy/rollout mode); limits still apply where a subscription exists. */
  enforcement: "on" | "off";
  /** Days of full access after a recurring charge fails (Razorpay keeps retrying while `pending`). */
  pendingGraceDays: number;
  /** What a paused subscription gets. */
  pausedAccess: "full" | "restricted";
  /** Hours after the trial/first charge date during which access continues while the first charge settles. */
  chargeSettlementHours: number;
};
export const DEFAULT_POLICY: AccessPolicy = { enforcement: "off", pendingGraceDays: 3, pausedAccess: "restricted", chargeSettlementHours: 48 };

export type BillingSnapshot = {
  subscriptionStatus: SubscriptionStatus;
  employeeLimit: number | null;
  currentPeriodEnd: number | null;
  trialEndsAt: number | null;
  startAt: number | null;
  pendingSince: number | null;
};
export type Access = {
  /** Paid CRM features usable. Billing, recovery and account pages are always reachable. */
  allowed: boolean;
  canAddEmployees: boolean;
  /** Status as the customer should see it (a cancelled subscription past its paid-through date shows as expired). */
  effectiveStatus: SubscriptionStatus;
  reason: string;
  /** Until when access continues without action (trial end, grace end, paid-through date). */
  accessUntil: number | null;
};

const DAY = 86_400_000;

export function evaluateAccess(s: BillingSnapshot, now: number, policy: AccessPolicy = DEFAULT_POLICY): Access {
  const r = (allowed: boolean, reason: string, accessUntil: number | null = null, effectiveStatus: SubscriptionStatus = s.subscriptionStatus, canAdd = allowed): Access =>
    ({ allowed, canAddEmployees: allowed && canAdd, effectiveStatus, reason, accessUntil });
  const settle = policy.chargeSettlementHours * 3_600_000;
  let out: Access;
  switch (s.subscriptionStatus) {
    case "active": out = r(true, "Subscription active.", s.currentPeriodEnd); break;
    case "free_trial":
      out = s.trialEndsAt !== null && now < s.trialEndsAt
        ? r(true, "Free plan.", s.trialEndsAt)
        : r(false, "Your free 7-day plan has ended. Choose a paid plan to continue.", s.trialEndsAt, "expired");
      break;
    case "trialing": {
      const end = s.trialEndsAt ?? s.startAt;
      out = end !== null && now < end + settle ? r(true, "Free trial.", end) : r(false, "Your trial has ended and the first payment has not been confirmed.", end);
      break;
    }
    case "authenticated": {
      const start = s.startAt ?? now;
      out = now < start + settle ? r(true, "Payment authorized; the first charge is being processed.", start + settle) : r(false, "The first payment has not been confirmed.");
      break;
    }
    case "pending": {
      const until = (s.pendingSince ?? now) + policy.pendingGraceDays * DAY;
      out = now < until ? r(true, "A recurring payment failed. Razorpay will retry; update your payment method to avoid interruption.", until)
        : r(false, "A recurring payment failed and the grace period has ended. Complete the payment to restore access.", until);
      break;
    }
    case "halted": out = r(false, "Payments failed repeatedly and the subscription is halted. Start a new subscription to restore access."); break;
    case "cancelled":
      out = s.currentPeriodEnd !== null && now < s.currentPeriodEnd
        ? r(true, "Subscription cancelled; access continues until the end of the paid period.", s.currentPeriodEnd, "cancelled", false)
        : r(false, "Your subscription has ended. Subscribe again to restore access.", s.currentPeriodEnd, "expired");
      break;
    case "paused": out = policy.pausedAccess === "full" ? r(true, "Subscription paused.", null, "paused", false) : r(false, "Subscription paused. Resume it to restore access."); break;
    case "completed": out = r(false, "Your subscription has completed all billing cycles. Subscribe again to continue."); break;
    case "expired": out = r(false, "Your subscription has expired. Subscribe again to continue."); break;
    case "created": out = r(false, "Payment authorization was not completed."); break;
    default: out = r(false, "No active subscription. Choose a plan to start.");
  }
  if (policy.enforcement === "off" && !out.allowed) return { ...out, allowed: true, canAddEmployees: true, reason: `${out.reason} (Billing enforcement is off.)` };
  return out;
}

// ---------- seats ----------
/** Accounts that use a seat: every active, non-deleted account except the Super Admin(s) who own the company. */
export const countsTowardSeats = (e: { role: string; active?: boolean; deleted?: boolean }) => e.active !== false && !e.deleted && e.role !== "super_admin";

/** Whether one more seat fits. `limit` null = no limit (no subscription while enforcement is off). */
export function seatCheck(used: number, reserved: number, limit: number | null) {
  if (limit === null) return { ok: true, remaining: null as number | null };
  const remaining = limit - used - reserved;
  return { ok: remaining > 0, remaining: Math.max(0, remaining) };
}

/** Live reservations (unexpired) from the `pendingSeats` map on the company document. */
export const liveReservations = (pending: Record<string, unknown> | undefined, now: number) =>
  Object.entries(pending || {}).filter(([, exp]) => typeof exp === "number" && exp > now).map(([id]) => id);

// ---------- plan changes ----------
export type ChangeWhen = "now" | "cycle_end";
export type ChangeCheck = { direction: "upgrade" | "downgrade" | "cycle_change" | "same"; allowed: boolean; error?: string; warning?: string };

export function checkPlanChange(input: { current: { planId: string; cycle: BillingCycle; limit: number; price: number }; next: { planId: string; cycle: BillingCycle; limit: number; price: number; isActive: boolean }; seatsUsed: number; when: ChangeWhen; acknowledgeOverLimit?: boolean }): ChangeCheck {
  const { current, next, seatsUsed, when } = input;
  if (current.planId === next.planId && current.cycle === next.cycle) return { direction: "same", allowed: false, error: "You are already on this plan." };
  if (!next.isActive) return { direction: "same", allowed: false, error: "This plan is not available." };
  const direction = next.limit > current.limit || (next.limit === current.limit && next.price > current.price) ? "upgrade" : next.limit < current.limit ? "downgrade" : "cycle_change";
  if (seatsUsed > next.limit) {
    if (when === "now") return { direction, allowed: false, error: `You have ${seatsUsed} active employees but ${next.limit} are allowed on the new plan. Deactivate ${seatsUsed - next.limit} first, or schedule the change for the end of the billing cycle.` };
    if (!input.acknowledgeOverLimit) return { direction, allowed: false, error: "OVER_LIMIT_ACK_REQUIRED", warning: `You have ${seatsUsed} active employees; the new plan allows ${next.limit}. Existing employees are kept, but you can't add or reactivate anyone until you are under the limit.` };
    return { direction, allowed: true, warning: `After the change you will be ${seatsUsed - next.limit} over the employee limit. Nobody is removed, but new employees can't be added until you are under it.` };
  }
  return { direction, allowed: true };
}

// ---------- signatures ----------
const safeEqualHex = (a: string, b: string) => {
  const x = Buffer.from(a, "utf8"), y = Buffer.from(b, "utf8");
  return x.length === y.length && timingSafeEqual(x, y);
};
/** Checkout handler signature for subscriptions: HMAC_SHA256(payment_id + "|" + subscription_id, key_secret). */
export function verifyCheckoutSignature(paymentId: string, subscriptionId: string, signature: string, keySecret: string) {
  if (!paymentId || !subscriptionId || !signature || !keySecret) return false;
  const expected = createHmac("sha256", keySecret).update(`${paymentId}|${subscriptionId}`).digest("hex");
  return safeEqualHex(expected, signature);
}
/** Webhook signature: HMAC_SHA256(raw request body, webhook secret), hex, in the X-Razorpay-Signature header. */
export function verifyWebhookSignature(rawBody: string, signature: string, webhookSecret: string) {
  if (!signature || !webhookSecret) return false;
  const expected = createHmac("sha256", webhookSecret).update(rawBody, "utf8").digest("hex");
  return safeEqualHex(expected, signature);
}

// ---------- revenue ----------
/** Monthly recurring revenue (rupees) of one company: yearly plans count as 1/12 per month. Only paying states count. */
export function monthlyRevenue(c: { subscriptionStatus: SubscriptionStatus; billingCycle: BillingCycle | null; planAmount: number | null }) {
  if (!c.planAmount || !c.billingCycle || !["active", "pending"].includes(c.subscriptionStatus)) return 0;
  const rupees = c.planAmount / 100;
  return c.billingCycle === "yearly" ? rupees / 12 : rupees;
}

// ---------- webhook idempotency ----------
/**
 * What to do with a webhook delivery given the stored `billing_events/{eventId}` record: already done → duplicate;
 * another delivery started < 2 min ago → in_progress (acknowledged; that delivery returns 500 itself if it fails);
 * new, failed or stuck → claim and process.
 */
export function webhookClaimDecision(existing: { processingStatus?: string; updatedAtMs?: number | null } | undefined, now: number): "duplicate" | "in_progress" | "claim" {
  if (!existing) return "claim";
  if (existing.processingStatus === "processed" || existing.processingStatus === "ignored") return "duplicate";
  if (existing.processingStatus === "processing" && existing.updatedAtMs && now - existing.updatedAtMs < 120_000) return "in_progress";
  return "claim";
}

export const SUPPORTED_WEBHOOK_EVENTS = [
  "subscription.authenticated", "subscription.activated", "subscription.charged", "subscription.pending", "subscription.halted",
  "subscription.cancelled", "subscription.paused", "subscription.resumed", "subscription.completed", "subscription.updated", "payment.failed"
] as const;
