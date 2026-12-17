import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { db } from "@/lib/firebase/admin";
import { errorResponse } from "@/lib/monitoring/http";
import { rateLimitUser } from "@/lib/monitoring/rate-limit";
import { zodError } from "@/lib/admin/schemas";
import { toPaise } from "@/lib/billing/core";
import { planPatchSchema } from "@/lib/billing/schemas";
import { fetchPlan, razorpayConfigured } from "@/lib/billing/razorpay";
import { companiesCol, invalidateBilling } from "@/lib/billing/state";
import { billingAudit, getPlans, invalidatePlans, plansCol, requirePlatformAdmin } from "@/lib/billing/server";

/** Full plan configuration, including the Razorpay plan IDs in use. Platform admins only. */
export async function GET(request: NextRequest) {
  try {
    await requirePlatformAdmin(request);
    return NextResponse.json({ plans: await getPlans(true), razorpayConfigured: razorpayConfigured() });
  } catch (e) { return errorResponse(e); }
}

/**
 * Edits a plan. A new price clears the stored Razorpay plan for that cycle, so the next new subscription creates a
 * Razorpay plan at the new price; existing subscribers keep the price of the Razorpay plan they authorized.
 * A new employee limit applies to every company on the plan straight away.
 */
export async function PATCH(request: NextRequest) {
  try {
    const user = await requirePlatformAdmin(request);
    rateLimitUser(user.uid, "sensitive");
    const parsed = planPatchSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: zodError(parsed.error) }, { status: 400 });
    const { planId, monthlyRazorpayPlanId, yearlyRazorpayPlanId, ...fields } = parsed.data;
    const before = (await getPlans(true)).find(p => p.planId === planId)!;
    const update: Record<string, unknown> = { ...fields, updatedAt: FieldValue.serverTimestamp(), updatedBy: user.uid };
    const monthlyPrice = fields.monthlyPrice ?? before.monthlyPrice, yearlyPrice = fields.yearlyPrice ?? before.yearlyPrice;
    if (fields.monthlyPrice !== undefined && toPaise(fields.monthlyPrice) !== before.monthlyRazorpayPlanAmount) { update.monthlyRazorpayPlanId = null; update.monthlyRazorpayPlanAmount = null; }
    if (fields.yearlyPrice !== undefined && toPaise(fields.yearlyPrice) !== before.yearlyRazorpayPlanAmount) { update.yearlyRazorpayPlanId = null; update.yearlyRazorpayPlanAmount = null; }

    // Linking an existing Razorpay plan: it must exist, bill the same period and charge the configured price.
    for (const [cycle, id, price] of [["monthly", monthlyRazorpayPlanId, monthlyPrice], ["yearly", yearlyRazorpayPlanId, yearlyPrice]] as const) {
      if (!id) continue;
      const rp = await fetchPlan(id);
      if (rp.period !== cycle || rp.interval !== 1) throw new Error(`BAD_REQUEST: Razorpay plan ${id} is not a ${cycle} plan`);
      if (rp.item.amount !== toPaise(price) || rp.item.currency !== "INR") throw new Error(`BAD_REQUEST: Razorpay plan ${id} charges ₹${rp.item.amount / 100}, but the ${cycle} price is ₹${price}`);
      update[`${cycle}RazorpayPlanId`] = id; update[`${cycle}RazorpayPlanAmount`] = rp.item.amount;
      update[`razorpayPlanIds.${id}`] = { cycle, amount: rp.item.amount };
    }
    // Dotted keys need update(), which requires the document: getPlans() above has seeded it.
    await plansCol().doc(planId).update(update);
    invalidatePlans();

    if (fields.employeeLimit !== undefined && fields.employeeLimit !== before.employeeLimit) {
      const affected = await companiesCol().where("planId", "==", planId).get();
      for (let i = 0; i < affected.docs.length; i += 400) {
        const b = db.batch();
        affected.docs.slice(i, i + 400).forEach(d => b.update(d.ref, { employeeLimit: fields.employeeLimit, updatedAt: FieldValue.serverTimestamp() }));
        await b.commit();
      }
      affected.docs.forEach(d => invalidateBilling(d.id));
    }
    await billingAudit({ companyId: "_platform", action: "plan_config_updated", previousPlan: planId, newPlan: planId, performedBy: user.uid, details: { changed: Object.keys(parsed.data).filter(k => k !== "planId"), before: { monthlyPrice: before.monthlyPrice, yearlyPrice: before.yearlyPrice, employeeLimit: before.employeeLimit, isActive: before.isActive } } });
    return NextResponse.json({ ok: true, plans: await getPlans(true) });
  } catch (e) { return errorResponse(e); }
}
