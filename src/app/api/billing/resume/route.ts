import { NextRequest, NextResponse } from "next/server";
import { errorResponse } from "@/lib/monitoring/http";
import { adminAudit } from "@/lib/admin/server";
import { resumeSubscription } from "@/lib/billing/razorpay";
import { getBilling } from "@/lib/billing/state";
import { applySubscriptionEntity, billingAudit, notifyTransition, requireBilling } from "@/lib/billing/server";

/** Resumes a paused subscription (Razorpay `resume_at: now`). */
export async function POST(request: NextRequest) {
  try {
    const { user } = await requireBilling(request, "billing.manage", { write: true });
    const org = user.organizationId;
    const billing = await getBilling(org, true);
    if (!billing.razorpaySubscriptionId || billing.subscriptionStatus !== "paused") throw new Error("BAD_REQUEST: Only a paused subscription can be resumed");
    const sub = await resumeSubscription(billing.razorpaySubscriptionId);
    const r = await applySubscriptionEntity(sub, `user:${user.uid}`);
    if (r) await notifyTransition(r);
    await billingAudit({ companyId: org, action: "resumed", previousPlan: billing.planId, newPlan: billing.planId, performedBy: user.uid, details: { subscriptionId: billing.razorpaySubscriptionId } });
    await adminAudit(request, user, "billing.resume", { details: { subscriptionId: billing.razorpaySubscriptionId } });
    return NextResponse.json({ ok: true, status: r?.status ?? null });
  } catch (e) { return errorResponse(e); }
}
