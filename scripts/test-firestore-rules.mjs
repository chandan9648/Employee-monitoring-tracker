// Firestore Security Rules test against the local emulator (no extra packages):
//   firebase emulators:exec --only firestore --project demo-rules "node scripts/test-firestore-rules.mjs"
// Every collection must refuse direct client reads and writes, whatever claims the signed-in user has
// (all tenant access goes through the server API, which enforces organization and role).
const HOST = process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8080";
const PROJECT = process.env.GCLOUD_PROJECT || "demo-rules";
const BASE = `http://${HOST}/v1/projects/${PROJECT}/databases/(default)/documents`;

/** Unsigned ID token (the emulator accepts these) with the given custom claims. */
function token(claims) {
  const b64 = o => Buffer.from(JSON.stringify(o)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  return `${b64({ alg: "none", typ: "JWT" })}.${b64({ iss: `https://securetoken.google.com/${PROJECT}`, aud: PROJECT, auth_time: now, iat: now, exp: now + 3600, sub: claims.uid, user_id: claims.uid, email_verified: true, ...claims })}.`;
}
const users = {
  anonymous: null,
  employeeOrgA: token({ uid: "emp_a", organizationId: "org_a", role: "employee" }),
  superAdminOrgA: token({ uid: "owner_a", organizationId: "org_a", role: "super_admin" }),
  superAdminOrgB: token({ uid: "owner_b", organizationId: "org_b", role: "super_admin" }),
  platformAdmin: token({ uid: "plat", organizationId: "org_p", role: "super_admin", platformAdmin: true })
};
const PATHS = [
  "organizations/org_a", "organizations/org_a/invitations/inv1", "organizations/org_a/teams/t1", "organizations/org_b/users/u1",
  "organization_registry/abc", "employees/emp_a", "attendance/org_a_emp_a_2026-12-17", "location_verifications/v1", "employee_tasks/t1",
  "leave_requests/l1", "audit_logs/a1", "notifications/n1", "notification_tombstones/n1", "company_settings/org_a", "companies/org_a", "subscription_plans/starter",
  "company_subscriptions/sub_1", "payment_history/pay_1", "billing_events/evt_1", "trial_registry/k1", "departments/d1"
];

// Seed one document per path with admin rights (bypasses rules), so reads test the rules and not "not found".
const ADMIN = { Authorization: "Bearer owner" };
for (const p of PATHS) {
  const r = await fetch(`${BASE}/${p}`, { method: "PATCH", headers: { ...ADMIN, "Content-Type": "application/json" }, body: JSON.stringify({ fields: { organizationId: { stringValue: p.includes("org_b") ? "org_b" : "org_a" } } }) });
  if (!r.ok) throw new Error(`seed ${p}: ${r.status} ${await r.text()}`);
}

let pass = 0, fail = 0;
for (const [who, t] of Object.entries(users)) {
  const headers = t ? { Authorization: `Bearer ${t}` } : {};
  for (const p of PATHS) {
    const read = await fetch(`${BASE}/${p}`, { headers });
    const write = await fetch(`${BASE}/${p}`, { method: "PATCH", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify({ fields: { role: { stringValue: "super_admin" }, subscriptionStatus: { stringValue: "active" } } }) });
    const del = await fetch(`${BASE}/${p}`, { method: "DELETE", headers });
    for (const [op, res] of [["read", read], ["write", write], ["delete", del]]) {
      if (res.status === 403) pass++;
      else { fail++; console.error(`✗ ${who} could ${op} ${p} (HTTP ${res.status})`); }
    }
  }
  // Listing another organization's collection must fail too.
  const list = await fetch(`${BASE}/employees`, { headers });
  if (list.status === 403) pass++; else { fail++; console.error(`✗ ${who} could list employees (HTTP ${list.status})`); }
}
console.log(`Firestore rules: ${pass} denied as expected, ${fail} unexpectedly allowed`);
process.exit(fail ? 1 : 0);
