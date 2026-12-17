import "server-only";

/**
 * Minimal Razorpay REST client (https://razorpay.com/docs/api/payments/subscriptions/).
 * Credentials come from server-only env vars and are never logged or returned to the browser.
 */
const BASE = "https://api.razorpay.com/v1";

export class RazorpayError extends Error {
  constructor(message: string, public status: number, public code?: string) { super(message); this.name = "RazorpayError"; }
}

export function razorpayKeys() {
  const keyId = process.env.RAZORPAY_KEY_ID || "";
  const keySecret = process.env.RAZORPAY_KEY_SECRET || "";
  if (!keyId || !keySecret) throw new Error("BILLING_NOT_CONFIGURED");
  return { keyId, keySecret };
}
export const razorpayConfigured = () => !!(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
export const isTestMode = () => (process.env.RAZORPAY_KEY_ID || "").startsWith("rzp_test_");

async function call<T>(method: "GET" | "POST" | "PATCH", path: string, body?: unknown): Promise<T> {
  const { keyId, keySecret } = razorpayKeys();
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(20_000),
    cache: "no-store"
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    // Razorpay error descriptions are safe to show ("The id provided does not exist", …); they never contain keys.
    const err = (data as { error?: { description?: string; code?: string } }).error;
    throw new RazorpayError(err?.description || `Razorpay request failed (${res.status})`, res.status, err?.code);
  }
  return data as T;
}

// ---------- entities (only the fields we use) ----------
export type RzpPlan = { id: string; period: string; interval: number; item: { name: string; amount: number; currency: string } };
export type RzpSubscription = {
  id: string; plan_id: string; status: string; customer_id: string | null; quantity: number;
  current_start: number | null; current_end: number | null; start_at: number | null; end_at: number | null; charge_at: number | null; ended_at: number | null;
  total_count: number; paid_count: number; remaining_count: number | string | null; auth_attempts: number;
  has_scheduled_changes: boolean; change_scheduled_at: number | null; short_url: string | null; notes: Record<string, string> | unknown[]; created_at: number;
};
export type RzpPayment = { id: string; amount: number; currency: string; status: string; method?: string; invoice_id?: string | null; subscription_id?: string | null; order_id?: string | null; error_description?: string | null; created_at: number };
export type RzpInvoice = { id: string; subscription_id?: string | null; payment_id?: string | null; amount: number; status: string; short_url?: string | null; currency?: string; issued_at?: number | null; paid_at?: number | null; billing_start?: number | null; billing_end?: number | null };

// ---------- plans ----------
export const createPlan = (input: { period: "monthly" | "yearly"; name: string; amount: number; description: string; notes: Record<string, string> }) =>
  call<RzpPlan>("POST", "/plans", { period: input.period, interval: 1, item: { name: input.name, amount: input.amount, currency: "INR", description: input.description }, notes: input.notes });
export const fetchPlan = (id: string) => call<RzpPlan>("GET", `/plans/${encodeURIComponent(id)}`);

// ---------- subscriptions ----------
export const createSubscription = (input: { planId: string; totalCount: number; startAt?: number; expireBy?: number; notes: Record<string, string> }) =>
  call<RzpSubscription>("POST", "/subscriptions", {
    plan_id: input.planId, total_count: input.totalCount, quantity: 1, customer_notify: 1,
    ...(input.startAt ? { start_at: input.startAt } : {}), ...(input.expireBy ? { expire_by: input.expireBy } : {}), notes: input.notes
  });
export const fetchSubscription = (id: string) => call<RzpSubscription>("GET", `/subscriptions/${encodeURIComponent(id)}`);
export const cancelSubscription = (id: string, atCycleEnd: boolean) =>
  call<RzpSubscription>("POST", `/subscriptions/${encodeURIComponent(id)}/cancel`, { cancel_at_cycle_end: atCycleEnd ? 1 : 0 });
/** Plan change through Razorpay's Update Subscription API; `cycle_end` schedules it for the next renewal. */
export const updateSubscription = (id: string, input: { planId: string; when: "now" | "cycle_end"; remainingCount?: number }) =>
  call<RzpSubscription>("PATCH", `/subscriptions/${encodeURIComponent(id)}`, {
    plan_id: input.planId, quantity: 1, schedule_change_at: input.when, customer_notify: 1, ...(input.remainingCount ? { remaining_count: input.remainingCount } : {})
  });
export const fetchScheduledChanges = (id: string) => call<RzpSubscription>("GET", `/subscriptions/${encodeURIComponent(id)}/retrieve_scheduled_changes`);
export const cancelScheduledChanges = (id: string) => call<RzpSubscription>("POST", `/subscriptions/${encodeURIComponent(id)}/cancel_scheduled_changes`, {});
export const resumeSubscription = (id: string) => call<RzpSubscription>("POST", `/subscriptions/${encodeURIComponent(id)}/resume`, { resume_at: "now" });

// ---------- invoices ----------
export const fetchInvoice = (id: string) => call<RzpInvoice>("GET", `/invoices/${encodeURIComponent(id)}`);
