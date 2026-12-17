import { NextRequest, NextResponse } from "next/server";
import { errorResponse } from "@/lib/monitoring/http";
import { evaluateAccess, monthlyRevenue } from "@/lib/billing/core";
import { accessPolicy, companiesCol, toBilling } from "@/lib/billing/state";
import { eventsCol, getPlans, paymentsCol, requirePlatformAdmin, toPaymentRow } from "@/lib/billing/server";

/**
 * Platform Super Admin overview: every company's subscription, revenue and distribution, recent payments.
 * Requires the `platformAdmin` claim; ordinary company admins get 403.
 */
export async function GET(request: NextRequest) {
  try {
    await requirePlatformAdmin(request);
    const [companies, plans, payments, failed] = await Promise.all([
      companiesCol().get(), getPlans(),
      paymentsCol().orderBy("paymentDate", "desc").limit(100).get(),
      eventsCol().where("processingStatus", "==", "failed").count().get()
    ]);
    const now = Date.now();
    const rows = companies.docs.map(d => {
      const b = toBilling(d.id, d.data());
      const access = evaluateAccess(b, now, accessPolicy(b));
      return { ...b, effectiveStatus: access.effectiveStatus, accessAllowed: access.allowed, mrr: monthlyRevenue(b) };
    }).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    const count = (pred: (r: (typeof rows)[number]) => boolean) => rows.filter(pred).length;
    const mrr = Math.round(rows.reduce((a, r) => a + r.mrr, 0));
    const live = rows.filter(r => ["active", "pending", "trialing", "authenticated"].includes(r.subscriptionStatus));
    return NextResponse.json({
      stats: {
        companies: rows.length, active: count(r => r.subscriptionStatus === "active"), trial: count(r => r.subscriptionStatus === "trialing" || (r.subscriptionStatus === "free_trial" && r.accessAllowed)),
        pending: count(r => r.subscriptionStatus === "pending"), halted: count(r => r.subscriptionStatus === "halted"),
        cancelled: count(r => r.subscriptionStatus === "cancelled"), expired: count(r => r.effectiveStatus === "expired" || r.subscriptionStatus === "completed"),
        mrr, arr: mrr * 12, failedEvents: failed.data().count
      },
      distribution: plans.map(p => ({ planId: p.planId, name: p.name, monthly: live.filter(r => r.planId === p.planId && r.billingCycle === "monthly").length, yearly: live.filter(r => r.planId === p.planId && r.billingCycle === "yearly").length })),
      companies: rows, payments: payments.docs.map(toPaymentRow)
    });
  } catch (e) { return errorResponse(e); }
}
