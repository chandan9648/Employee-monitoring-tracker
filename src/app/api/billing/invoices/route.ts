import { NextRequest, NextResponse } from "next/server";
import { errorResponse } from "@/lib/monitoring/http";
import { fetchInvoice, razorpayConfigured } from "@/lib/billing/razorpay";
import { paymentsCol, requireBilling, toPaymentRow } from "@/lib/billing/server";

/**
 * Invoices of the caller's company: one per recurring charge Razorpay generated. With ?id=inv_… the invoice's live
 * details (status, hosted invoice link) are fetched from Razorpay — only if a payment of this company references it.
 */
export async function GET(request: NextRequest) {
  try {
    const { user } = await requireBilling(request, "billing.view");
    const snap = await paymentsCol().where("companyId", "==", user.organizationId).orderBy("paymentDate", "desc").limit(200).get();
    const rows = snap.docs.map(toPaymentRow).filter(p => p.invoiceId);
    const id = new URL(request.url).searchParams.get("id");
    if (id) {
      if (!/^inv_[A-Za-z0-9]{6,40}$/.test(id) || !rows.some(r => r.invoiceId === id)) throw new Error("NOT_FOUND");
      if (!razorpayConfigured()) throw new Error("BILLING_NOT_CONFIGURED");
      const inv = await fetchInvoice(id);
      return NextResponse.json({
        id: inv.id, status: inv.status, amount: inv.amount, currency: inv.currency || "INR", url: inv.short_url || null,
        issuedAt: inv.issued_at ? inv.issued_at * 1000 : null, paidAt: inv.paid_at ? inv.paid_at * 1000 : null,
        periodStart: inv.billing_start ? inv.billing_start * 1000 : null, periodEnd: inv.billing_end ? inv.billing_end * 1000 : null
      });
    }
    return NextResponse.json({ items: rows.map(r => ({ invoiceId: r.invoiceId, paymentId: r.razorpayPaymentId, amount: r.amount, currency: r.currency, status: r.status, paymentDate: r.paymentDate })) });
  } catch (e) { return errorResponse(e); }
}
