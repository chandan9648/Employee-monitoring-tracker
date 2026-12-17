import { NextRequest, NextResponse } from "next/server";
import { errorResponse } from "@/lib/monitoring/http";
import { evaluateAccess } from "@/lib/billing/core";
import { accessPolicy, companyBillingRef, toBilling } from "@/lib/billing/state";
import { organizationProfile } from "@/lib/organization/server";
import { billingAuditCol, paymentsCol, requirePlatformAdmin, seatUsage, subsCol, toAuditRow, toPaymentRow, toSubRow } from "@/lib/billing/server";

type Params = { params: Promise<{ id: string }> };

/** One company's subscription details, payments, subscriptions and audit trail. Platform admins only. */
export async function GET(request: NextRequest, { params }: Params) {
  try {
    await requirePlatformAdmin(request);
    const { id } = await params;
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) throw new Error("NOT_FOUND");
    const snap = await companyBillingRef(id).get();
    if (!snap.exists) throw new Error("NOT_FOUND");
    const billing = toBilling(id, snap.data());
    const [subs, payments, audit, seatsUsed, organization] = await Promise.all([
      subsCol().where("companyId", "==", id).orderBy("createdAt", "desc").limit(20).get(),
      paymentsCol().where("companyId", "==", id).orderBy("paymentDate", "desc").limit(50).get(),
      billingAuditCol().where("companyId", "==", id).orderBy("timestamp", "desc").limit(50).get(),
      seatUsage(id), organizationProfile(id)
    ]);
    return NextResponse.json({
      billing, access: evaluateAccess(billing, Date.now(), accessPolicy(billing)), seatsUsed, organization,
      subscriptions: subs.docs.map(toSubRow), payments: payments.docs.map(toPaymentRow), audit: audit.docs.map(toAuditRow)
    });
  } catch (e) { return errorResponse(e); }
}
