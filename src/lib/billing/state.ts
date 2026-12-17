import "server-only";
import { db } from "@/lib/firebase/admin";
import { toMs } from "@/lib/monitoring/members";
import {
  type Access, type AccessPolicy, type BillingCycle, type SubscriptionStatus, DEFAULT_POLICY, evaluateAccess, isCycle
} from "@/lib/billing/core";

/**
 * `companies/{organizationId}` holds the authoritative subscription state of a company (one per organization).
 * Only trusted server code writes it: the billing API after verified Razorpay calls, and the signed webhook.
 */
export const companiesCol = () => db.collection("companies");
export const companyBillingRef = (org: string) => companiesCol().doc(org);

export type PendingChange = { planId: string; billingCycle: BillingCycle; effectiveAt: number | null; requestedAt: number | null };
export type CompanyBilling = {
  companyId: string;
  companyName: string;
  ownerId: string | null;
  planId: string | null;
  subscriptionStatus: SubscriptionStatus;
  employeeLimit: number | null;
  billingCycle: BillingCycle | null;
  /** Amount (paise) per cycle of the Razorpay plan the company is on. */
  planAmount: number | null;
  razorpayCustomerId: string | null;
  razorpaySubscriptionId: string | null;
  /** A subscription created for checkout but not authorized yet (does not replace the current one until it is). */
  pendingSubscriptionId: string | null;
  currentPeriodStart: number | null;
  currentPeriodEnd: number | null;
  nextChargeAt: number | null;
  startAt: number | null;
  trialEndsAt: number | null;
  trialUsed: boolean;
  pendingSince: number | null;
  cancelAtCycleEnd: boolean;
  pendingChange: PendingChange | null;
  lastPaymentFailedAt: number | null;
  /** Organizations created through self-service signup are always billed, whatever BILLING_ENFORCEMENT says. */
  billingEnforced: boolean;
  createdAt: number | null;
  updatedAt: number | null;
};

const STATUSES: SubscriptionStatus[] = ["none", "free_trial", "created", "trialing", "authenticated", "active", "pending", "halted", "cancelled", "paused", "completed", "expired"];
const str = (v: unknown) => (typeof v === "string" && v ? v : null);
const numOrNull = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

export function toBilling(id: string, raw: FirebaseFirestore.DocumentData = {}): CompanyBilling {
  const pc = raw.pendingChange;
  return {
    companyId: id, companyName: typeof raw.companyName === "string" ? raw.companyName : "", ownerId: str(raw.ownerId), planId: str(raw.planId),
    subscriptionStatus: STATUSES.includes(raw.subscriptionStatus) ? raw.subscriptionStatus : "none",
    employeeLimit: numOrNull(raw.employeeLimit), billingCycle: isCycle(raw.billingCycle) ? raw.billingCycle : null, planAmount: numOrNull(raw.planAmount),
    razorpayCustomerId: str(raw.razorpayCustomerId), razorpaySubscriptionId: str(raw.razorpaySubscriptionId), pendingSubscriptionId: str(raw.pendingSubscriptionId),
    currentPeriodStart: toMs(raw.currentPeriodStart), currentPeriodEnd: toMs(raw.currentPeriodEnd), nextChargeAt: toMs(raw.nextChargeAt), startAt: toMs(raw.startAt),
    trialEndsAt: toMs(raw.trialEndsAt), trialUsed: raw.trialUsed === true, pendingSince: toMs(raw.pendingSince), cancelAtCycleEnd: raw.cancelAtCycleEnd === true,
    pendingChange: pc && typeof pc.planId === "string" && isCycle(pc.billingCycle) ? { planId: pc.planId, billingCycle: pc.billingCycle, effectiveAt: toMs(pc.effectiveAt), requestedAt: toMs(pc.requestedAt) } : null,
    lastPaymentFailedAt: toMs(raw.lastPaymentFailedAt), billingEnforced: raw.billingEnforced === true, createdAt: toMs(raw.createdAt), updatedAt: toMs(raw.updatedAt)
  };
}

const cache = new Map<string, { at: number; value: CompanyBilling }>();
/** Company billing state, cached 15 s per server instance (the webhook and billing API invalidate it). */
export async function getBilling(org: string, fresh = false): Promise<CompanyBilling> {
  const hit = cache.get(org);
  if (!fresh && hit && Date.now() - hit.at < 15_000) return hit.value;
  const snap = await companyBillingRef(org).get();
  const value = toBilling(org, snap.data());
  cache.set(org, { at: Date.now(), value });
  return value;
}
export const invalidateBilling = (org: string) => cache.delete(org);

/**
 * Access policy from env (server-only). Defaults keep existing companies working until enforcement is switched on;
 * a company flagged billingEnforced (every self-registered organization) is always enforced.
 */
export function accessPolicy(billing?: { billingEnforced?: boolean }): AccessPolicy {
  const n = (v: string | undefined, d: number) => (v !== undefined && v !== "" && Number.isFinite(Number(v)) ? Math.max(0, Number(v)) : d);
  return {
    enforcement: process.env.BILLING_ENFORCEMENT === "on" || billing?.billingEnforced ? "on" : "off",
    pendingGraceDays: n(process.env.BILLING_PENDING_GRACE_DAYS, DEFAULT_POLICY.pendingGraceDays),
    pausedAccess: process.env.BILLING_PAUSED_ACCESS === "full" ? "full" : "restricted",
    chargeSettlementHours: DEFAULT_POLICY.chargeSettlementHours
  };
}

export async function subscriptionAccess(org: string): Promise<{ billing: CompanyBilling; access: Access }> {
  const billing = await getBilling(org);
  return { billing, access: evaluateAccess(billing, Date.now(), accessPolicy(billing)) };
}

/**
 * Reusable server-side subscription guard for paid CRM features. Throws SUBSCRIPTION_REQUIRED (HTTP 402) when the
 * company's subscription does not allow access. Billing, payment recovery and account pages don't call it.
 */
export async function assertSubscriptionAccess(org: string) {
  const { access } = await subscriptionAccess(org);
  if (!access.allowed) throw new Error(`SUBSCRIPTION_REQUIRED: ${access.reason}`);
  return access;
}
