import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { errorResponse } from "@/lib/monitoring/http";
import { adminAudit } from "@/lib/admin/server";
import { zodError } from "@/lib/admin/schemas";
import { verifyCheckoutSignature } from "@/lib/billing/core";
import { verifySchema } from "@/lib/billing/schemas";
import { razorpayKeys } from "@/lib/billing/razorpay";
import { getBilling } from "@/lib/billing/state";
import { billingAudit, notifyTransition, reconcileSubscription, requireBilling, subsCol } from "@/lib/billing/server";

/**
 * Verifies the Checkout handler response (HMAC with the key secret) for a subscription of the caller's company.
 * A valid signature only proves the response came from Razorpay; the subscription state is then taken from
 * Razorpay's API (server to server), never from the browser. Webhooks keep it up to date afterwards.
 */
export async function POST(request: NextRequest) {
  try {
    const { user } = await requireBilling(request, "billing.manage", { write: true });
    const org = user.organizationId;
    const parsed = verifySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: zodError(parsed.error) }, { status: 400 });
    const { razorpay_payment_id: paymentId, razorpay_subscription_id: subscriptionId, razorpay_signature: signature } = parsed.data;

    const subDoc = await subsCol().doc(subscriptionId).get();
    if (!subDoc.exists || subDoc.data()?.companyId !== org) throw new Error("NOT_FOUND");
    if (!verifyCheckoutSignature(paymentId, subscriptionId, signature, razorpayKeys().keySecret)) {
      await billingAudit({ companyId: org, action: "checkout_signature_invalid", performedBy: user.uid, details: { subscriptionId } });
      await adminAudit(request, user, "billing.checkout_verify", { result: "denied", details: { subscriptionId } });
      return NextResponse.json({ error: "Payment verification failed. If money was debited, it will be refunded by Razorpay or reflected once confirmed." }, { status: 400 });
    }
    await subDoc.ref.set({ checkoutVerifiedAt: FieldValue.serverTimestamp(), checkoutPaymentId: paymentId }, { merge: true });
    const result = await reconcileSubscription(subscriptionId, `checkout:${user.uid}`).catch(e => { console.error("post-checkout reconcile failed", e instanceof Error ? e.message : e); return null; });
    if (result) await notifyTransition(result);
    await billingAudit({ companyId: org, action: "checkout_verified", performedBy: user.uid, details: { subscriptionId, paymentId } });
    await adminAudit(request, user, "billing.checkout_verify", { details: { subscriptionId } });
    const billing = await getBilling(org, true);
    return NextResponse.json({ ok: true, status: result?.status ?? "processing", subscriptionStatus: billing.subscriptionStatus });
  } catch (e) { return errorResponse(e); }
}
