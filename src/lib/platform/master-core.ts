// Pure aggregation for the Master Admin overview (no Firebase imports, unit-tested in master-core.test.ts).
import { countsTowardSeats } from "../billing/core.ts";

export type MemberIn = { uid: string; organizationId: string; role: string; active?: boolean; deleted?: boolean; name?: string; email?: string };
export type OrgIn = { id: string; name: string; status: string; email: string | null; mobile: string | null; industry: string | null; companySize: string | null; ownerId: string | null; createdAt: number | null };
export type BillingIn = {
  companyId: string; companyName: string; ownerId: string | null; planId: string | null; billingCycle: string | null; subscriptionStatus: string; effectiveStatus: string; accessAllowed: boolean;
  employeeLimit: number | null; mrr: number; razorpaySubscriptionId: string | null; currentPeriodEnd: number | null; trialEndsAt: number | null; createdAt: number | null;
};
export type PaymentIn = { companyId: string; amount: number; status: string; paymentDate: number | null };

/** Paid plan currently in force (or being retried): counts as a paying customer. */
export const PAYING_STATUSES = ["active", "authenticated", "pending", "trialing"];

export type MasterRow = {
  organizationId: string; name: string; status: string; ownerName: string | null; ownerEmail: string | null; mobile: string | null; industry: string | null; companySize: string | null;
  createdAt: number | null; planId: string | null; billingCycle: string | null; subscriptionStatus: string; effectiveStatus: string; accessAllowed: boolean;
  employeeLimit: number | null; seatsUsed: number; members: number; byRole: Record<string, number>; mrr: number;
  totalPaid: number; payments: number; lastPaymentAt: number | null; purchased: boolean; paying: boolean; currentPeriodEnd: number | null; trialEndsAt: number | null;
};

export function buildMasterRows(orgs: OrgIn[], billing: BillingIn[], members: MemberIn[], payments: PaymentIn[]): MasterRow[] {
  const ids = new Set([...orgs.map(o => o.id), ...billing.map(b => b.companyId), ...members.map(m => m.organizationId).filter(Boolean)]);
  const orgById = new Map(orgs.map(o => [o.id, o])), billById = new Map(billing.map(b => [b.companyId, b]));
  const memberByUid = new Map(members.map(m => [m.uid, m]));
  const membersOf = new Map<string, MemberIn[]>();
  for (const m of members) if (m.organizationId) (membersOf.get(m.organizationId) || membersOf.set(m.organizationId, []).get(m.organizationId)!).push(m);
  const paid = new Map<string, { total: number; n: number; last: number | null }>();
  for (const p of payments) {
    if (p.status !== "captured") continue;
    const cur = paid.get(p.companyId) || { total: 0, n: 0, last: null };
    cur.total += p.amount || 0; cur.n++; cur.last = Math.max(cur.last || 0, p.paymentDate || 0) || cur.last;
    paid.set(p.companyId, cur);
  }
  return [...ids].map(id => {
    const o = orgById.get(id), b = billById.get(id), ms = (membersOf.get(id) || []).filter(m => !m.deleted);
    const ownerId = o?.ownerId || b?.ownerId || null;
    const owner = (ownerId && memberByUid.get(ownerId)) || ms.find(m => m.role === "super_admin") || null;
    const byRole: Record<string, number> = {};
    for (const m of ms) byRole[m.role] = (byRole[m.role] || 0) + 1;
    const pay = paid.get(id);
    const status = b?.subscriptionStatus || "none";
    const paying = !!b && PAYING_STATUSES.includes(status) && !!b.planId && b.planId !== "free";
    return {
      organizationId: id, name: o?.name || b?.companyName || id, status: o?.status || "active",
      ownerName: owner?.name || null, ownerEmail: owner?.email || o?.email || null, mobile: o?.mobile || null, industry: o?.industry || null, companySize: o?.companySize || null,
      createdAt: o?.createdAt ?? b?.createdAt ?? null, planId: b?.planId || null, billingCycle: b?.billingCycle || null, subscriptionStatus: status,
      effectiveStatus: b?.effectiveStatus || "none", accessAllowed: b?.accessAllowed ?? true, employeeLimit: b?.employeeLimit ?? null,
      seatsUsed: ms.filter(m => countsTowardSeats({ role: m.role, active: m.active, deleted: m.deleted })).length, members: ms.length, byRole, mrr: b?.mrr || 0,
      totalPaid: pay?.total || 0, payments: pay?.n || 0, lastPaymentAt: pay?.last || null,
      purchased: !!pay?.n || paying, paying, currentPeriodEnd: b?.currentPeriodEnd ?? null, trialEndsAt: b?.trialEndsAt ?? null
    };
  }).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

const monthKey = (ms: number) => new Date(ms).toISOString().slice(0, 7);

export function masterStats(rows: MasterRow[], now: number) {
  const months: string[] = [];
  const d = new Date(now);
  for (let i = 5; i >= 0; i--) months.push(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1)).toISOString().slice(0, 7));
  const thisMonth = monthKey(now);
  const mrr = Math.round(rows.reduce((a, r) => a + (r.paying ? r.mrr : 0), 0));
  return {
    companies: rows.length,
    purchased: rows.filter(r => r.purchased).length,
    paying: rows.filter(r => r.paying).length,
    freeTrial: rows.filter(r => r.subscriptionStatus === "free_trial" && r.accessAllowed).length,
    expired: rows.filter(r => !r.paying && ["expired", "cancelled", "halted", "completed"].includes(r.effectiveStatus)).length,
    noPlan: rows.filter(r => r.subscriptionStatus === "none").length,
    suspended: rows.filter(r => r.status === "suspended").length,
    employees: rows.reduce((a, r) => a + r.seatsUsed, 0),
    accounts: rows.reduce((a, r) => a + r.members, 0),
    revenuePaise: rows.reduce((a, r) => a + r.totalPaid, 0),
    mrr, arr: mrr * 12,
    newThisMonth: rows.filter(r => r.createdAt && monthKey(r.createdAt) === thisMonth).length,
    signups: months.map(m => ({ month: m, count: rows.filter(r => r.createdAt && monthKey(r.createdAt) === m).length })),
    byPlan: Object.entries(rows.filter(r => r.paying).reduce<Record<string, number>>((acc, r) => { const k = `${r.planId}${r.billingCycle ? ` · ${r.billingCycle}` : ""}`; acc[k] = (acc[k] || 0) + 1; return acc; }, {})).map(([plan, count]) => ({ plan, count }))
  };
}
