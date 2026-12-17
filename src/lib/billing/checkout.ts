"use client";
// Razorpay Checkout in the browser. It receives only the public key_id and a subscription ID created by the server;
// its success callback is sent to /api/billing/verify, and the subscription state always comes from the server.

export type CheckoutInfo = {
  keyId: string; subscriptionId: string; planName: string; amount: number; currency: string; billingCycle: string;
  isTrial: boolean; firstChargeAt: number | null; companyName: string; prefill: { name: string; email: string };
};
export type CheckoutSuccess = { razorpay_payment_id: string; razorpay_subscription_id: string; razorpay_signature: string };
export type CheckoutResult = { type: "success"; response: CheckoutSuccess } | { type: "dismissed" } | { type: "failed"; message: string };

type RazorpayInstance = { open: () => void; on: (event: string, cb: (r: { error?: { description?: string } }) => void) => void };
declare global { interface Window { Razorpay?: new (options: Record<string, unknown>) => RazorpayInstance } }

let loading: Promise<void> | null = null;
export function loadRazorpay(): Promise<void> {
  if (typeof window === "undefined") return Promise.reject(new Error("Checkout needs a browser"));
  if (window.Razorpay) return Promise.resolve();
  loading ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => { loading = null; reject(new Error("Couldn't load Razorpay Checkout. Check your connection or ad blocker and try again.")); };
    document.body.appendChild(s);
  });
  return loading;
}

/** Opens Checkout for a subscription; resolves once the customer authorizes, closes it, or a payment fails. */
export async function openSubscriptionCheckout(info: CheckoutInfo): Promise<CheckoutResult> {
  await loadRazorpay();
  return new Promise<CheckoutResult>(resolve => {
    let settled = false;
    const done = (r: CheckoutResult) => { if (!settled) { settled = true; resolve(r); } };
    const rzp = new window.Razorpay!({
      key: info.keyId,
      subscription_id: info.subscriptionId,
      name: info.companyName || "Work Pulse Analyzer",
      description: `${info.planName} plan · billed ${info.billingCycle}${info.isTrial ? " · free trial" : ""}`,
      prefill: info.prefill,
      notes: { plan: info.planName },
      theme: { color: "#2563eb" },
      handler: (response: CheckoutSuccess) => done({ type: "success", response }),
      modal: { ondismiss: () => done({ type: "dismissed" }), confirm_close: true }
    });
    rzp.on("payment.failed", r => done({ type: "failed", message: r.error?.description || "The payment failed." }));
    rzp.open();
  });
}

export const inr = (rupees: number) => `₹${rupees.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
export const inrPaise = (paise: number | null | undefined) => (typeof paise === "number" ? inr(paise / 100) : "—");
export const fmtDay = (ms: number | null | undefined) => (ms ? new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "—");
