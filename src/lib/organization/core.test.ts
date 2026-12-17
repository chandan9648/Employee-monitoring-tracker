// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  assertOwnedRecord, canInviteRole, hashInviteSecret, inviteSecretMatches, inviteState, inviteeClaims, ledTeams, mintInviteToken,
  newOrganizationId, normalizeOrgName, ORG_ID_RE, ownerClaims, parseInviteToken, passwordProblems, registryKey, requireSameOrganization,
  signupSchema, teamMemberUids
} from "./core.ts";
import { ROLES, TEAM_LEAD_ROLES, isAdminAreaRole, resolvePermissions } from "../admin/permissions.ts";
import { countsTowardSeats, evaluateAccess } from "../billing/core.ts";

const validSignup = {
  organizationName: "Acme Technologies Pvt Ltd", fullName: "Asha Rao", email: "Asha@Acme.example", mobileNumber: "9876543210",
  password: "Str0ng!Pass", confirmPassword: "Str0ng!Pass", acceptTerms: true
};

test("signup: valid input parses and normalizes email; optional fields default", () => {
  const r = signupSchema.safeParse(validSignup);
  assert.equal(r.success, true);
  assert.equal(r.data!.email, "asha@acme.example");
  assert.equal(r.data!.website, "");
  assert.equal(r.data!.companySize, "");
});

test("signup: rejects missing organization, bad email, weak or mismatched password, unaccepted terms", () => {
  const fails = (patch: Record<string, unknown>, path: string) => {
    const r = signupSchema.safeParse({ ...validSignup, ...patch });
    assert.equal(r.success, false, `expected failure for ${path}`);
    assert.ok(r.error!.issues.some(i => i.path[0] === path), `issue on ${path}: ${JSON.stringify(r.error!.issues)}`);
  };
  fails({ organizationName: "" }, "organizationName");
  fails({ organizationName: "--" }, "organizationName");
  fails({ email: "not-an-email" }, "email");
  fails({ password: "weakpass", confirmPassword: "weakpass" }, "password");
  fails({ confirmPassword: "Other!Pass1" }, "confirmPassword");
  fails({ acceptTerms: false }, "acceptTerms");
  fails({ mobileNumber: "12" }, "mobileNumber");
  fails({ mobileNumber: "+91 98765 43210" }, "mobileNumber");
  fails({ mobileNumber: "98765432101" }, "mobileNumber");
  fails({ mobileNumber: "98765abcde" }, "mobileNumber");
  assert.deepEqual(passwordProblems("Str0ng!Pass"), []);
  assert.ok(passwordProblems("asharao!A1x", "asharao@x.com").includes("no part of your email address"));
});

test("duplicate organizations: normalized names collide regardless of case, punctuation and legal suffix", () => {
  const n = normalizeOrgName("Acme Technologies Pvt. Ltd.");
  assert.equal(n, normalizeOrgName("ACME   technologies private limited"));
  assert.equal(n, normalizeOrgName("Acme-Technologies"));
  assert.notEqual(n, normalizeOrgName("Acme Tech"));
  assert.equal(normalizeOrgName("Café & Co"), normalizeOrgName("cafe and"));
  // The registry key is a hash, never the user-typed name.
  assert.match(registryKey(n), /^[0-9a-f]{40}$/);
  assert.ok(!registryKey(n).includes("acme"));
});

test("organization IDs are random and immutable-format, never derived from the name", () => {
  const ids = new Set(Array.from({ length: 200 }, () => newOrganizationId()));
  assert.equal(ids.size, 200);
  for (const id of ids) assert.match(id, ORG_ID_RE);
});

test("signup user becomes Super Admin of the new organization only; invitees get the invited role", () => {
  const c = ownerClaims("org_abc123");
  assert.deepEqual(c, { organizationId: "org_abc123", role: "super_admin", employeeId: "EMP0001", verifyEmail: true });
  const i = inviteeClaims({ organizationId: "org_abc123", role: "hr" }, "EMP0007");
  assert.deepEqual(i, { organizationId: "org_abc123", role: "hr", employeeId: "EMP0007" });
  assert.equal("verifyEmail" in i, false);
});

test("tenant isolation: Organization A can't act on Organization B by changing organizationId", () => {
  const userA = { organizationId: "org_a" };
  assert.equal(requireSameOrganization(userA), "org_a");
  assert.equal(requireSameOrganization(userA, "org_a"), "org_a");
  assert.throws(() => requireSameOrganization(userA, "org_b"), /FORBIDDEN/);
  assert.throws(() => requireSameOrganization({ organizationId: "" }), /FORBIDDEN/);
  // Records of another organization look missing (no probing of IDs).
  assert.deepEqual(assertOwnedRecord(userA, { organizationId: "org_a", x: 1 }), { organizationId: "org_a", x: 1 });
  assert.throws(() => assertOwnedRecord(userA, { organizationId: "org_b" }), /NOT_FOUND/);
  assert.throws(() => assertOwnedRecord(userA, null), /NOT_FOUND/);
});

test("invitations: token round-trip, tampering and other-organization tokens fail", () => {
  const { token, secretHash } = mintInviteToken("org_a", "A".repeat(20));
  const t = parseInviteToken(token)!;
  assert.equal(t.organizationId, "org_a");
  assert.equal(inviteSecretMatches(t.secret, secretHash), true);
  assert.equal(inviteSecretMatches(t.secret.slice(0, -1) + (t.secret.endsWith("a") ? "b" : "a"), secretHash), false);
  // Same secret presented for a different organization's invitation: the stored hash there differs.
  const other = mintInviteToken("org_b", "B".repeat(20));
  assert.equal(inviteSecretMatches(t.secret, other.secretHash), false);
  assert.equal(parseInviteToken("garbage"), null);
  assert.equal(parseInviteToken("org_a.short.secret"), null);
  assert.notEqual(secretHash, hashInviteSecret("something-else"));
  assert.ok(!secretHash.includes(t.secret));
});

test("invitations: expiry, single use and revocation", () => {
  const now = Date.now();
  assert.equal(inviteState({ status: "pending", expiresAt: now + 1000 }, now), "pending");
  assert.equal(inviteState({ status: "pending", expiresAt: now - 1 }, now), "expired");
  assert.equal(inviteState({ status: "accepted", expiresAt: now + 1000 }, now), "accepted");
  assert.equal(inviteState({ status: "revoked", expiresAt: now + 1000 }, now), "revoked");
  assert.equal(inviteState({ status: "pending", expiresAt: null }, now), "expired");
});

test("unauthorized role assignment is refused", () => {
  assert.equal(canInviteRole("super_admin", "super_admin"), true);
  assert.equal(canInviteRole("super_admin", "tech"), true);
  assert.equal(canInviteRole("admin", "super_admin"), false);
  assert.equal(canInviteRole("admin", "admin"), false);
  assert.equal(canInviteRole("hr", "hr"), false);
  assert.equal(canInviteRole("hr", "employee"), true);
  assert.equal(canInviteRole("hr", "tech"), true);
  for (const role of ROLES) {
    assert.equal(canInviteRole("employee", role), false);
    assert.equal(canInviteRole("manager", role), false);
    assert.equal(canInviteRole("tech", role), false);
  }
});

test("tech role: staff panel, no admin permissions, counts toward the employee limit, can lead teams", () => {
  assert.ok((ROLES as readonly string[]).includes("tech"));
  assert.equal(isAdminAreaRole("tech"), false);
  assert.deepEqual(resolvePermissions("tech", { tech: ["billing.manage"] }), []);
  assert.equal(countsTowardSeats({ role: "tech" }), true);
  assert.equal(countsTowardSeats({ role: "hr" }), true);
  assert.equal(countsTowardSeats({ role: "super_admin" }), false);
  assert.ok((TEAM_LEAD_ROLES as string[]).includes("tech"));
});

test("team leads only see the teams they lead", () => {
  const teams = [{ id: "t1", leadUids: ["m1"], memberUids: ["e1", "e2"] }, { id: "t2", leadUids: ["m2"], memberUids: ["e3"] }, { id: "t3", leadUids: ["m1", "m2"], memberUids: ["e2", "e4"] }];
  const mine = ledTeams(teams, "m1");
  assert.deepEqual(mine.map(t => t.id), ["t1", "t3"]);
  assert.deepEqual(teamMemberUids(mine).sort(), ["e1", "e2", "e4"]);
  assert.deepEqual(ledTeams(teams, "e1"), []);
});

test("self-registered organizations without a subscription are restricted when enforcement applies", () => {
  const base = { subscriptionStatus: "none", planId: null, employeeLimit: null, currentPeriodEnd: null, trialEndsAt: null, pendingSince: null, cancelAtCycleEnd: false, startAt: null, nextChargeAt: null, lastPaymentFailedAt: null };
  const on = evaluateAccess(base as never, Date.now(), { enforcement: "on", pendingGraceDays: 3, pausedAccess: "restricted", chargeSettlementHours: 48 });
  assert.equal(on.allowed, false);
  assert.equal(on.canAddEmployees, false);
});
