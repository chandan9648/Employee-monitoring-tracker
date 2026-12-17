import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/firebase/admin";
import { errorResponse } from "@/lib/monitoring/http";
import { toMs } from "@/lib/monitoring/members";
import { evaluateAccess, monthlyRevenue } from "@/lib/billing/core";
import { accessPolicy, companiesCol, toBilling } from "@/lib/billing/state";
import { getPlans, paymentsCol, requirePlatformAdmin } from "@/lib/billing/server";
import { buildMasterRows, masterStats } from "@/lib/platform/master-core";

export const dynamic = "force-dynamic";

/**
 * Master Admin overview: every organization with its owner, plan, subscription state, employee count and payments,
 * plus platform totals. Requires the `platformAdmin` claim; company admins get 403.
 */
export async function GET(request: NextRequest) {
  try {
    await requirePlatformAdmin(request);
    const [orgSnap, compSnap, empSnap, paySnap, settingsSnap, plans] = await Promise.all([
      db.collection("organizations").get(),
      companiesCol().get(),
      db.collection("employees").select("organizationId", "role", "active", "deleted", "name", "email").get(),
      paymentsCol().select("companyId", "amount", "status", "paymentDate").get(),
      db.collection("company_settings").select("company").get(),
      getPlans()
    ]);
    const now = Date.now();
    const settingsName = new Map(settingsSnap.docs.map(d => [d.id, String(d.data().company?.name || "")]));
    const orgs = orgSnap.docs.map(d => {
      const x = d.data();
      return { id: d.id, name: String(x.organizationName || settingsName.get(d.id) || d.id), status: String(x.status || "active"), email: x.email || null, mobile: x.mobileNumber || null, industry: x.industry || null, companySize: x.companySize || null, ownerId: x.ownerId || null, createdAt: toMs(x.createdAt) };
    });
    const billing = compSnap.docs.map(d => {
      const b = toBilling(d.id, d.data());
      const access = evaluateAccess(b, now, accessPolicy(b));
      return { ...b, companyName: b.companyName || settingsName.get(d.id) || "", effectiveStatus: access.effectiveStatus, accessAllowed: access.allowed, mrr: monthlyRevenue(b) };
    });
    const members = empSnap.docs.map(d => { const x = d.data(); return { uid: d.id, organizationId: String(x.organizationId || ""), role: String(x.role || "employee"), active: x.active, deleted: x.deleted, name: x.name || "", email: x.email || "" }; });
    const payments = paySnap.docs.map(d => { const x = d.data(); return { companyId: String(x.companyId || ""), amount: Number(x.amount) || 0, status: String(x.status || ""), paymentDate: toMs(x.paymentDate) }; });
    const rows = buildMasterRows(orgs, billing, members, payments);
    const planName = Object.fromEntries(plans.map(p => [p.planId, p.name]));
    return NextResponse.json({ stats: masterStats(rows, now), rows, planName: { ...planName, free: "Free" } });
  } catch (e) { return errorResponse(e); }
}
