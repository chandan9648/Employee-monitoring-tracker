// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import {
  type BillingSnapshot, type PlanConfig, DEFAULT_PLANS, DEFAULT_POLICY, checkPlanChange, countsTowardSeats, evaluateAccess, liveReservations,
  isLive, mapRazorpayStatus, monthlyRevenue, planForRazorpayId, seatCheck, toPaise, verifyCheckoutSignature, verifyWebhookSignature, webhookClaimDecision
} from "./core.ts";
import { DEFAULT_ROLE_PERMISSIONS, resolvePermissions } from "../admin/permissions.ts";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 17, 12);
const ON = { ...DEFAULT_POLICY, enforcement: "on" as const };
const snap = (s: Partial<BillingSnapshot>): BillingSnapshot => ({ subscriptionStatus: "none", employeeLimit: null, currentPeriodEnd: null, trialEndsAt: null, startAt: null, pendingSince: null, ...s });

test("checkout signature: HMAC(payment_id|subscription_id) with the key secret", () => {
  const secret = "test_secret";
  const sig = createHmac("sha256", secret).update("pay_ABC|sub_XYZ").digest("hex");
  assert.equal(verifyCheckoutSignature("pay_ABC", "sub_XYZ", sig, secret), true);
  assert.equal(verifyCheckoutSignature("pay_ABC", "sub_OTHER", sig, secret), false, "signature bound to the subscription");
  assert.equal(verifyCheckoutSignature("pay_ABC", "sub_XYZ", sig, "wrong_secret"), false);
  assert.equal(verifyCheckoutSignature("pay_ABC", "sub_XYZ", "0".repeat(64), secret), false);
  assert.equal(verifyCheckoutSignature("pay_ABC", "sub_XYZ", "", secret), false);
});

test("webhook signature: verified against the exact raw body", () => {
  const secret = "whsec";
  const body = JSON.stringify({ event: "subscription.charged", payload: {} });
  const sig = createHmac("sha256", secret).update(body).digest("hex");
  assert.equal(verifyWebhookSignature(body, sig, secret), true);
  assert.equal(verifyWebhookSignature(body + " ", sig, secret), false, "re-serialized/tampered body is rejected");
  assert.equal(verifyWebhookSignature(body, sig.slice(0, 10), secret), false);
  assert.equal(verifyWebhookSignature(body, sig, ""), false, "missing secret never verifies");
});

test("webhook idempotency: duplicates are acknowledged, failures are retried", () => {
  assert.equal(webhookClaimDecision(undefined, NOW), "claim");
  assert.equal(webhookClaimDecision({ processingStatus: "processed" }, NOW), "duplicate");
  assert.equal(webhookClaimDecision({ processingStatus: "ignored" }, NOW), "duplicate");
  assert.equal(webhookClaimDecision({ processingStatus: "processing", updatedAtMs: NOW - 10_000 }, NOW), "in_progress");
  assert.equal(webhookClaimDecision({ processingStatus: "processing", updatedAtMs: NOW - 10 * 60_000 }, NOW), "claim", "stuck processing is retried");
  assert.equal(webhookClaimDecision({ processingStatus: "failed" }, NOW), "claim");
});

test("Razorpay status mapping", () => {
  assert.equal(mapRazorpayStatus("authenticated", { isTrial: true, startAtMs: NOW + 5 * DAY, now: NOW }), "trialing");
  assert.equal(mapRazorpayStatus("authenticated", { isTrial: false, startAtMs: NOW, now: NOW }), "authenticated");
  assert.equal(mapRazorpayStatus("authenticated", { isTrial: true, startAtMs: NOW - DAY, now: NOW }), "authenticated", "trial over, first charge pending");
  for (const s of ["active", "pending", "halted", "cancelled", "completed", "expired", "paused", "created"]) assert.equal(mapRazorpayStatus(s, { isTrial: false, startAtMs: null, now: NOW }), s);
  assert.equal(mapRazorpayStatus("something_new", { isTrial: false, startAtMs: null, now: NOW }), "created", "unknown never grants access");
});

test("access policy per status", () => {
  assert.equal(evaluateAccess(snap({ subscriptionStatus: "active", currentPeriodEnd: NOW + 10 * DAY }), NOW, ON).allowed, true);
  // Trial: until trial end (+ settlement window for the first charge).
  assert.equal(evaluateAccess(snap({ subscriptionStatus: "trialing", trialEndsAt: NOW + DAY }), NOW, ON).allowed, true);
  assert.equal(evaluateAccess(snap({ subscriptionStatus: "trialing", trialEndsAt: NOW - 3 * DAY }), NOW, ON).allowed, false);
  // Free ₹0 plan: access until trialEndsAt exactly (no settlement window — nothing is charged), then expired.
  const free = evaluateAccess(snap({ subscriptionStatus: "free_trial", trialEndsAt: NOW + DAY, employeeLimit: 5 }), NOW, ON);
  assert.equal(free.allowed, true); assert.equal(free.canAddEmployees, true);
  const freeOver = evaluateAccess(snap({ subscriptionStatus: "free_trial", trialEndsAt: NOW - 1 }), NOW, ON);
  assert.equal(freeOver.allowed, false); assert.equal(freeOver.effectiveStatus, "expired");
  assert.equal(isLive("free_trial"), false, "a free plan never blocks buying a paid plan");
  // Pending: grace period from when payments started failing.
  assert.equal(evaluateAccess(snap({ subscriptionStatus: "pending", pendingSince: NOW - DAY }), NOW, ON).allowed, true);
  assert.equal(evaluateAccess(snap({ subscriptionStatus: "pending", pendingSince: NOW - 4 * DAY }), NOW, ON).allowed, false);
  assert.equal(evaluateAccess(snap({ subscriptionStatus: "pending", pendingSince: NOW - 4 * DAY }), NOW, { ...ON, pendingGraceDays: 7 }).allowed, true, "configurable grace");
  // Halted / expired / completed / none: restricted.
  for (const s of ["halted", "expired", "completed", "none", "created"] as const) assert.equal(evaluateAccess(snap({ subscriptionStatus: s }), NOW, ON).allowed, false, s);
  // Cancelled: until paid-through date, then shown as expired; no new employees meanwhile.
  const c1 = evaluateAccess(snap({ subscriptionStatus: "cancelled", currentPeriodEnd: NOW + 5 * DAY }), NOW, ON);
  assert.equal(c1.allowed, true); assert.equal(c1.canAddEmployees, false); assert.equal(c1.accessUntil, NOW + 5 * DAY);
  const c2 = evaluateAccess(snap({ subscriptionStatus: "cancelled", currentPeriodEnd: NOW - DAY }), NOW, ON);
  assert.equal(c2.allowed, false); assert.equal(c2.effectiveStatus, "expired");
  // Paused: configurable.
  assert.equal(evaluateAccess(snap({ subscriptionStatus: "paused" }), NOW, ON).allowed, false);
  assert.equal(evaluateAccess(snap({ subscriptionStatus: "paused" }), NOW, { ...ON, pausedAccess: "full" }).allowed, true);
});

test("enforcement off keeps existing companies working", () => {
  const a = evaluateAccess(snap({ subscriptionStatus: "none" }), NOW, { ...DEFAULT_POLICY, enforcement: "off" });
  assert.equal(a.allowed, true);
  assert.equal(a.canAddEmployees, true);
  assert.match(a.reason, /enforcement is off/);
});

test("seats: Super Admin doesn't count, inactive and deleted don't count", () => {
  assert.equal(countsTowardSeats({ role: "employee" }), true);
  assert.equal(countsTowardSeats({ role: "hr", active: true }), true);
  assert.equal(countsTowardSeats({ role: "super_admin", active: true }), false);
  assert.equal(countsTowardSeats({ role: "employee", active: false }), false);
  assert.equal(countsTowardSeats({ role: "employee", deleted: true }), false);
});

test("employee limit: reservations count, so parallel adds can't exceed it", () => {
  assert.deepEqual(seatCheck(4, 0, 5), { ok: true, remaining: 1 });
  assert.equal(seatCheck(4, 1, 5).ok, false, "a concurrent reservation takes the last seat");
  assert.equal(seatCheck(5, 0, 5).ok, false);
  assert.equal(seatCheck(9, 0, 5).ok, false, "over limit after downgrade");
  assert.equal(seatCheck(1000, 0, null).ok, true, "no limit without subscription in rollout mode");
  assert.deepEqual(liveReservations({ a: NOW + 1000, b: NOW - 1, c: "x" }, NOW), ["a"]);
});

test("plan changes: downgrade checks the current employee count", () => {
  const growth = { planId: "growth", cycle: "monthly" as const, limit: 15, price: 999 };
  const starter = { planId: "starter", cycle: "monthly" as const, limit: 5, price: 499, isActive: true };
  const business = { planId: "business", cycle: "monthly" as const, limit: 40, price: 1999, isActive: true };
  assert.deepEqual(checkPlanChange({ current: growth, next: business, seatsUsed: 12, when: "now" }), { direction: "upgrade", allowed: true });
  assert.equal(checkPlanChange({ current: growth, next: starter, seatsUsed: 4, when: "now" }).allowed, true);
  const blocked = checkPlanChange({ current: growth, next: starter, seatsUsed: 8, when: "now" });
  assert.equal(blocked.allowed, false); assert.match(blocked.error!, /Deactivate 3/);
  const needsAck = checkPlanChange({ current: growth, next: starter, seatsUsed: 8, when: "cycle_end" });
  assert.equal(needsAck.allowed, false); assert.equal(needsAck.error, "OVER_LIMIT_ACK_REQUIRED"); assert.ok(needsAck.warning);
  const acked = checkPlanChange({ current: growth, next: starter, seatsUsed: 8, when: "cycle_end", acknowledgeOverLimit: true });
  assert.equal(acked.allowed, true); assert.equal(acked.direction, "downgrade"); assert.ok(acked.warning);
  assert.equal(checkPlanChange({ current: growth, next: { ...growth, isActive: true }, seatsUsed: 1, when: "now" }).allowed, false, "same plan");
  assert.equal(checkPlanChange({ current: growth, next: { ...business, isActive: false }, seatsUsed: 1, when: "now" }).allowed, false, "disabled plan");
  assert.equal(checkPlanChange({ current: growth, next: { ...growth, cycle: "yearly", price: 9990, isActive: true }, seatsUsed: 1, when: "cycle_end" }).direction, "upgrade");
});

test("plans: defaults, Razorpay plan lookup incl. old prices, revenue", () => {
  assert.equal(DEFAULT_PLANS.starter.monthlyPrice, 499); assert.equal(DEFAULT_PLANS.starter.employeeLimit, 5);
  assert.equal(DEFAULT_PLANS.growth.monthlyPrice, 999); assert.equal(DEFAULT_PLANS.growth.employeeLimit, 15);
  assert.equal(DEFAULT_PLANS.business.monthlyPrice, 1999); assert.equal(DEFAULT_PLANS.business.employeeLimit, 40);
  assert.equal(toPaise(499), 49900);
  const plan = { planId: "growth", monthlyRazorpayPlanId: "plan_new", yearlyRazorpayPlanId: null, monthlyRazorpayPlanAmount: 109900, yearlyRazorpayPlanAmount: null, razorpayPlanIds: { plan_old: { cycle: "monthly", amount: 99900 } } } as unknown as PlanConfig;
  assert.equal(planForRazorpayId([plan], "plan_new")?.amount, 109900);
  assert.equal(planForRazorpayId([plan], "plan_old")?.amount, 99900, "subscribers on an old price still map");
  assert.equal(planForRazorpayId([plan], "plan_unknown"), null);
  assert.equal(monthlyRevenue({ subscriptionStatus: "active", billingCycle: "monthly", planAmount: 99900 }), 999);
  assert.equal(monthlyRevenue({ subscriptionStatus: "active", billingCycle: "yearly", planAmount: 1199900 }), 11999 / 12);
  assert.equal(monthlyRevenue({ subscriptionStatus: "trialing", billingCycle: "monthly", planAmount: 99900 }), 0, "trials aren't revenue");
});

test("billing permissions: only the Super Admin manages billing by default", () => {
  assert.ok(resolvePermissions("super_admin").includes("billing.manage"));
  assert.ok(!resolvePermissions("admin").includes("billing.manage"));
  assert.ok(resolvePermissions("admin").includes("billing.view"));
  assert.ok(!DEFAULT_ROLE_PERMISSIONS.hr.includes("billing.view"));
  assert.deepEqual(resolvePermissions("employee"), []);
});
