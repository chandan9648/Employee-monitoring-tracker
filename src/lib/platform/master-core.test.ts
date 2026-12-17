// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { type BillingIn, buildMasterRows, masterStats } from "./master-core.ts";

const NOW = Date.UTC(2026, 11, 17, 12);
const bill = (companyId: string, x: Partial<BillingIn>): BillingIn => ({
  companyId, companyName: "", ownerId: null, planId: null, billingCycle: null, subscriptionStatus: "none", effectiveStatus: "none", accessAllowed: true,
  employeeLimit: null, mrr: 0, razorpaySubscriptionId: null, currentPeriodEnd: null, trialEndsAt: null, createdAt: null, ...x
});

test("master overview: employees per company, buyers, revenue", () => {
  const orgs = [
    { id: "org_a", name: "Acme", status: "active", email: "o@acme.test", mobile: "9876543210", industry: null, companySize: null, ownerId: "ua", createdAt: NOW - 86400_000 },
    { id: "org_b", name: "Beta", status: "suspended", email: null, mobile: null, industry: null, companySize: null, ownerId: "ub", createdAt: Date.UTC(2026, 6, 1) }
  ];
  const billing = [
    bill("org_a", { planId: "growth", billingCycle: "monthly", subscriptionStatus: "active", effectiveStatus: "active", employeeLimit: 15, mrr: 999, razorpaySubscriptionId: "sub_1" }),
    bill("org_b", { planId: "free", subscriptionStatus: "free_trial", effectiveStatus: "free_trial", employeeLimit: 5 }),
    bill("org_legacy", { companyName: "Legacy Co" })
  ];
  const members = [
    { uid: "ua", organizationId: "org_a", role: "super_admin", name: "Asha", email: "o@acme.test" },
    { uid: "e1", organizationId: "org_a", role: "employee" },
    { uid: "e2", organizationId: "org_a", role: "hr" },
    { uid: "e3", organizationId: "org_a", role: "employee", active: false },
    { uid: "e4", organizationId: "org_a", role: "employee", deleted: true },
    { uid: "ub", organizationId: "org_b", role: "super_admin", name: "Bo" },
    { uid: "l1", organizationId: "org_legacy", role: "employee" }
  ];
  const payments = [
    { companyId: "org_a", amount: 99900, status: "captured", paymentDate: NOW - 1000 },
    { companyId: "org_a", amount: 99900, status: "failed", paymentDate: NOW },
    { companyId: "org_b", amount: 49900, status: "captured", paymentDate: NOW - 5000 } // paid once, now on free plan
  ];
  const rows = buildMasterRows(orgs, billing, members, payments);
  const a = rows.find(r => r.organizationId === "org_a")!, b = rows.find(r => r.organizationId === "org_b")!, l = rows.find(r => r.organizationId === "org_legacy")!;
  assert.equal(a.seatsUsed, 2); // employee + hr; owner, inactive and deleted don't count
  assert.equal(a.members, 4); // deleted excluded
  assert.deepEqual(a.byRole, { super_admin: 1, employee: 2, hr: 1 });
  assert.equal(a.ownerName, "Asha");
  assert.equal(a.totalPaid, 99900); assert.equal(a.payments, 1);
  assert.equal(a.paying, true); assert.equal(a.purchased, true);
  assert.equal(b.paying, false); assert.equal(b.purchased, true); // has a captured payment
  assert.equal(l.name, "Legacy Co"); assert.equal(l.seatsUsed, 1); assert.equal(l.purchased, false);

  const s = masterStats(rows, NOW);
  assert.equal(s.companies, 3);
  assert.equal(s.purchased, 2); assert.equal(s.paying, 1); assert.equal(s.freeTrial, 1); assert.equal(s.noPlan, 1); assert.equal(s.suspended, 1);
  assert.equal(s.employees, 3);
  assert.equal(s.revenuePaise, 149800);
  assert.equal(s.mrr, 999); assert.equal(s.arr, 999 * 12);
  assert.equal(s.newThisMonth, 1);
  assert.equal(s.signups.length, 6); assert.equal(s.signups.at(-1)!.month, "2026-12"); assert.equal(s.signups.at(-1)!.count, 1);
  assert.deepEqual(s.byPlan, [{ plan: "growth · monthly", count: 1 }]);
});
