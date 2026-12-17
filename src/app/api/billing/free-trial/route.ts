import { NextRequest, NextResponse } from "next/server";
import { errorResponse } from "@/lib/monitoring/http";
import { adminAudit } from "@/lib/admin/server";
import { requireBilling, startFreePlan } from "@/lib/billing/server";

/** Starts the ₹0 plan (7 days by default). No payment and no Razorpay call; once per company and owner. */
export async function POST(request: NextRequest) {
  try {
    const ctx = await requireBilling(request, "billing.manage", { write: true });
    const r = await startFreePlan(ctx.user.organizationId, ctx.user);
    await adminAudit(request, ctx.user, "billing.free_plan_start", { details: { trialEndsAt: r.trialEndsAt } });
    return NextResponse.json({ ok: true, ...r }, { status: 201 });
  } catch (e) { return errorResponse(e); }
}
