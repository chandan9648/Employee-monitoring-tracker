import { NextRequest, NextResponse } from "next/server";
import { errorResponse } from "@/lib/monitoring/http";
import { paymentsCol, requireBilling, toPaymentRow } from "@/lib/billing/server";

/** The caller's company payments (newest first, up to 200). Read-only; written only by verified webhooks/reconciliation. */
export async function GET(request: NextRequest) {
  try {
    const { user } = await requireBilling(request, "billing.view");
    const snap = await paymentsCol().where("companyId", "==", user.organizationId).orderBy("paymentDate", "desc").limit(200).get();
    return NextResponse.json({ items: snap.docs.map(toPaymentRow) });
  } catch (e) { return errorResponse(e); }
}
