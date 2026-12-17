// End-to-end multi-tenant test against Firebase emulators and a real Next.js server. Never touches a real project.
//   npm run test:e2e
// (runs: firebase emulators:exec --only auth,firestore --project demo-e2e "node scripts/e2e/tenancy.mjs")
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:net";
import { createHmac, generateKeyPairSync } from "node:crypto";

const PROJECT = process.env.GCLOUD_PROJECT || "demo-e2e";
const FS = process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8080";
const AUTH = process.env.FIREBASE_AUTH_EMULATOR_HOST || "127.0.0.1:9099";
const PORT = 3123, APP = `http://127.0.0.1:${PORT}`;
const WEBHOOK_SECRET = "e2e_webhook_secret";
const CRON_SECRET = "e2e_cron_secret";
if (!/^demo-/.test(PROJECT)) throw new Error("Refusing to run against a non-demo project");

// ---------- start the app against the emulators ----------
await new Promise((resolve, reject) => { const t = createServer().once("error", () => reject(new Error(`Port ${PORT} is busy — stop whatever runs there first`))).once("listening", () => t.close(resolve)).listen(PORT, "127.0.0.1"); });
const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
const server = spawn(process.platform === "win32" ? "npx.cmd" : "npx", ["next", "dev", "-p", String(PORT)], {
  shell: process.platform === "win32",
  env: {
    ...process.env, NEXT_DIST_DIR: ".next-e2e", NODE_ENV: "development",
    FIREBASE_PROJECT_ID: PROJECT, FIREBASE_CLIENT_EMAIL: `e2e@${PROJECT}.iam.gserviceaccount.com`, FIREBASE_PRIVATE_KEY: privateKey,
    FIRESTORE_EMULATOR_HOST: FS, FIREBASE_AUTH_EMULATOR_HOST: AUTH, GCLOUD_PROJECT: PROJECT,
    APP_CHECK_ENFORCE: "false", BILLING_ENFORCEMENT: "off", RAZORPAY_WEBHOOK_SECRET: WEBHOOK_SECRET, RAZORPAY_KEY_ID: "rzp_test_e2e", RAZORPAY_KEY_SECRET: "e2e_key_secret", CRON_SECRET,
    RESEND_API_KEY: "", EMAIL_FROM: "", APP_URL: APP, NEXT_TELEMETRY_DISABLED: "1"
  },
  stdio: ["ignore", "pipe", "pipe"]
});
let serverLog = "";
server.stdout.on("data", d => { serverLog += d; });
server.stderr.on("data", d => { serverLog += d; });
let stopped = false;
const stop = () => { if (stopped) return; stopped = true; try { if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(server.pid), "/T", "/F"], { stdio: "ignore" }); else server.kill("SIGTERM"); } catch { /* ignore */ } };
process.on("exit", stop);
process.on("uncaughtException", e => { console.error(e); stop(); process.exit(1); });
process.on("unhandledRejection", e => { console.error(e); stop(); process.exit(1); });

async function waitReady() {
  for (let i = 0; i < 180; i++) {
    try { const r = await fetch(`${APP}/api/billing/plans`); if (r.status < 500) return; } catch { /* not up */ }
    await new Promise(r => setTimeout(r, 1000));
  }
  console.error(serverLog.slice(-4000)); throw new Error("Next.js server did not start");
}

// ---------- helpers ----------
let pass = 0, fail = 0;
function check(name, ok, detail = "") { if (ok) { pass++; console.log(`  ✔ ${name}`); } else { fail++; console.log(`  ✗ ${name} ${detail}`); } }
async function call(method, path, token, body, headers = {}) {
  const r = await fetch(`${APP}${path}`, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...headers }, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) });
  let json = null; try { json = await r.json(); } catch { /* empty */ }
  return { status: r.status, body: json };
}
const is = (res, status) => [res.status === status, `(got ${res.status} ${JSON.stringify(res.body)?.slice(0, 200)})`];
async function signIn(email, password) {
  const r = await fetch(`http://${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password, returnSecureToken: true }) });
  const j = await r.json(); if (!r.ok) throw new Error(`sign-in ${email}: ${JSON.stringify(j)}`);
  return { token: j.idToken, uid: j.localId, claims: JSON.parse(Buffer.from(j.idToken.split(".")[1], "base64url").toString()) };
}
async function verifyEmail(uid) {
  const r = await fetch(`http://${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:update`, { method: "POST", headers: { Authorization: "Bearer owner", "Content-Type": "application/json" }, body: JSON.stringify({ localId: uid, emailVerified: true }) });
  if (!r.ok) throw new Error(`verify ${uid}: ${await r.text()}`);
}
async function seedDoc(path, fields) {
  const toVal = v => typeof v === "number" ? { integerValue: String(v) } : typeof v === "boolean" ? { booleanValue: v } : v instanceof Date ? { timestampValue: v.toISOString() } : v === null ? { nullValue: null } : { stringValue: String(v) };
  const r = await fetch(`http://${FS}/v1/projects/${PROJECT}/databases/(default)/documents/${path}?${Object.keys(fields).map(k => `updateMask.fieldPaths=${k}`).join("&")}`, { method: "PATCH", headers: { Authorization: "Bearer owner", "Content-Type": "application/json" }, body: JSON.stringify({ fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, toVal(v)])) }) });
  if (!r.ok) throw new Error(`seed ${path}: ${await r.text()}`);
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const PW = "Str0ng!Pass1";
const signup = (org, email, extra = {}) => call("POST", "/api/organizations/signup", null, { organizationName: org, fullName: "Owner Person", email, mobileNumber: "9876543210", password: PW, confirmPassword: PW, acceptTerms: true, ...extra });

// ---------- scenarios ----------
await waitReady();
console.log("Server ready. Running scenarios…\n");

console.log("1-3. Organization signup, first Super Admin, duplicates");
let r = await signup("Acme Technologies Pvt Ltd", "owner@acme.test");
check("new organization signup returns 201", ...is(r, 201));
const orgA = r.body?.organizationId;
check("organizationId is generated (org_…), not the company name", /^org_[a-z0-9]{20}$/.test(orgA || ""), orgA);
r = await signup("ACME technologies private limited", "other@acme.test");
check("duplicate (normalized) organization name is refused with 409", ...is(r, 409));
r = await signup("Different Name", "owner@acme.test");
check("duplicate owner email is refused with 409", ...is(r, 409));
r = await signup("Weak Co", "weak@weak.test", { password: "weak", confirmPassword: "weak" });
check("weak password is refused with 400", ...is(r, 400));
r = await signup("Beta Retail", "owner@beta.test");
check("second organization signup returns 201", ...is(r, 201));
const orgB = r.body?.organizationId;
r = await signup("Gamma", "owner@gamma.test");
check("signup endpoint is rate limited per IP (6th attempt → 429)", ...is(r, 429));

let ownerA = await signIn("owner@acme.test", PW);
check("signup user is super_admin of their new organization", ownerA.claims.role === "super_admin" && ownerA.claims.organizationId === orgA, JSON.stringify(ownerA.claims));
r = await call("GET", "/api/admin/employees", ownerA.token);
check("unverified owner is blocked (403 EMAIL_NOT_VERIFIED)", r.status === 403 && r.body?.code === "EMAIL_NOT_VERIFIED", `(got ${r.status} ${JSON.stringify(r.body)})`);
r = await call("GET", "/api/admin/me", ownerA.token);
check("unverified owner can still load /api/admin/me", ...is(r, 200));
await verifyEmail(ownerA.uid); ownerA = await signIn("owner@acme.test", PW);
r = await call("GET", "/api/admin/dashboard", ownerA.token);
check("verified owner without a plan gets 402 on paid features (signup orgs are always billed)", r.status === 402 && r.body?.code === "SUBSCRIPTION_INACTIVE", `(got ${r.status})`);
r = await call("GET", "/api/admin/organization", ownerA.token);
check("organization profile reachable without a plan", r.status === 200 && r.body?.organizationName === "Acme Technologies Pvt Ltd" && r.body?.ownerId === ownerA.uid, JSON.stringify(r.body));

let ownerB = await signIn("owner@beta.test", PW);
await verifyEmail(ownerB.uid); ownerB = await signIn("owner@beta.test", PW);

console.log("\nFree ₹0 plan");
r = await call("GET", "/api/billing/plans");
check("public pricing lists the ₹0 free plan", r.status === 200 && r.body?.freePlan?.monthlyPrice === 0 && r.body.freePlan.days === 7, JSON.stringify(r.body?.freePlan));
r = await call("POST", "/api/billing/subscription", ownerB.token, { planId: "starter", billingCycle: "monthly", trial: true });
check("paid plans can't be started as a trial anymore (400)", ...is(r, 400));
r = await call("POST", "/api/billing/free-trial", ownerB.token, {});
check("owner starts the free plan without payment (201)", r.status === 201 && r.body?.trialEndsAt > Date.now() + 6 * 86400_000, JSON.stringify(r.body));
r = await call("GET", "/api/admin/dashboard", ownerB.token);
check("free plan unlocks paid features", ...is(r, 200));
r = await call("POST", "/api/billing/free-trial", ownerB.token, {});
check("free plan can be used only once (409)", ...is(r, 409));
r = await call("GET", "/api/billing/subscription", ownerB.token);
check("billing shows status free_trial with the free employee limit", r.status === 200 && r.body.billing.subscriptionStatus === "free_trial" && r.body.billing.employeeLimit === 5, JSON.stringify(r.body?.billing)?.slice(0, 200));

// Activate a plan for org A directly in the emulator (Razorpay is tested separately); limit 3 seats.
const future = new Date(Date.now() + 20 * 86400_000);
await seedDoc(`companies/${orgA}`, { subscriptionStatus: "active", planId: "starter", billingCycle: "monthly", employeeLimit: 3, currentPeriodStart: new Date(), currentPeriodEnd: future, nextChargeAt: future, billingEnforced: true });
await seedDoc(`companies/${orgB}`, { subscriptionStatus: "active", planId: "growth", billingCycle: "monthly", employeeLimit: 15, currentPeriodStart: new Date(), currentPeriodEnd: future, nextChargeAt: future, billingEnforced: true });
await sleep(16_000); // billing state is cached for 15 s per server instance
r = await call("GET", "/api/admin/dashboard", ownerA.token);
check("with an active plan the dashboard opens", ...is(r, 200));

console.log("\n5-7. Invitations and role assignment");
async function invite(token, email, role, extra = {}) { return call("POST", "/api/admin/invitations", token, { email, name: email.split("@")[0], role, department: "", designation: "", ...extra }); }
async function accept(link, name) { const token = new URL(link).searchParams.get("token"); return { token, res: await call("POST", "/api/invitations", null, { token, name, password: PW }) }; }
r = await invite(ownerA.token, "hr@acme.test", "hr");
check("Super Admin invites HR (201, link returned, not emailed)", r.status === 201 && r.body?.link?.includes("/invite?token=") && r.body.emailed === false, JSON.stringify(r.body));
const hrInv = r.body;
r = await call("GET", `/api/invitations?token=${encodeURIComponent(new URL(hrInv.link).searchParams.get("token"))}`);
check("invitation preview shows organization and role", r.status === 200 && r.body?.organizationName === "Acme Technologies Pvt Ltd" && r.body?.role === "hr", JSON.stringify(r.body));
let a = await accept(hrInv.link, "Hema HR");
check("HR accepts invitation (201)", ...is(a.res, 201));
r = await call("POST", "/api/invitations", null, { token: a.token, name: "Again", password: PW });
check("an invitation link can't be used twice (409)", ...is(r, 409));
const hr = await signIn("hr@acme.test", PW);
check("HR account belongs to org A with role hr", hr.claims.organizationId === orgA && hr.claims.role === "hr", JSON.stringify(hr.claims));
r = await invite(hr.token, "boss@acme.test", "super_admin", { confirmSuperAdmin: true });
check("HR can't invite a Super Admin (403)", ...is(r, 403));
r = await invite(hr.token, "adm@acme.test", "admin");
check("HR can't invite an Admin (403)", ...is(r, 403));
r = await invite(ownerA.token, "boss2@acme.test", "super_admin");
check("inviting a Super Admin needs explicit confirmation (400)", ...is(r, 400));
const empLogin = await signIn("hr@acme.test", PW);
r = await call("PATCH", `/api/admin/employees/${empLogin.uid}`, hr.token, { role: "super_admin" });
check("a user can't give themselves Super Admin (403)", r.status === 403 || r.status === 400, `(got ${r.status})`);

r = await invite(hr.token, "emp@acme.test", "employee");
check("HR invites an employee (201)", ...is(r, 201));
a = await accept(r.body.link, "Eshan Employee");
check("employee accepts invitation (201)", ...is(a.res, 201));
r = await invite(ownerA.token, "mgr@acme.test", "manager");
a = await accept(r.body.link, "Mona Manager");
check("manager accepts invitation (201)", ...is(a.res, 201));

console.log("\n10. Employee limit (plan allows 3: HR + employee + manager)");
r = await invite(ownerA.token, "tech@acme.test", "tech");
check("tech can still be invited (limit is checked at account creation)", ...is(r, 201));
a = await accept(r.body.link, "Tara Tech");
check("4th seat is refused (403 EMPLOYEE_LIMIT_REACHED)", a.res.status === 403 && a.res.body?.code === "EMPLOYEE_LIMIT_REACHED", `(got ${a.res.status} ${JSON.stringify(a.res.body)})`);
r = await call("POST", "/api/admin/employees", ownerA.token, { name: "Direct Add", email: "direct@acme.test", password: PW, role: "employee" });
check("direct employee creation is limited too (403)", r.status === 403 && r.body?.code === "EMPLOYEE_LIMIT_REACHED", `(got ${r.status})`);
const parallel = await Promise.all([1, 2, 3].map(i => call("POST", "/api/admin/employees", ownerA.token, { name: `Par ${i}`, email: `par${i}@acme.test`, password: PW, role: "employee" })));
check("parallel creations can't exceed the limit", parallel.every(x => x.status === 403), parallel.map(x => x.status).join(","));
r = await call("POST", "/api/admin/employees", ownerA.token, { name: "Second Owner", email: "owner2@acme.test", password: PW, role: "super_admin" });
check("Super Admin accounts don't use a seat (201)", ...is(r, 201));

console.log("\n8-9. Organization A vs Organization B");
const emp = await signIn("emp@acme.test", PW);
const mgr = await signIn("mgr@acme.test", PW);
r = await call("GET", "/api/admin/employees?lite=1", ownerB.token);
check("org B's directory contains no org A people", r.status === 200 && !r.body.items.some(e => e.email.endsWith("@acme.test")), JSON.stringify(r.body?.items?.map(e => e.email)));
r = await call("GET", `/api/admin/employees/${emp.uid}`, ownerB.token);
check("org B can't read an org A employee by ID", r.status === 404 || r.status === 403, `(got ${r.status})`);
r = await call("PATCH", `/api/admin/employees/${emp.uid}`, ownerB.token, { name: "Hijacked" });
check("org B can't edit an org A employee", r.status === 404 || r.status === 403, `(got ${r.status})`);
r = await call("DELETE", `/api/admin/invitations/${hrInv.id}`, ownerB.token);
check("org B can't revoke org A's invitation (404)", ...is(r, 404));
r = await call("POST", "/api/admin/teams", ownerA.token, { name: "Platform Team", leadUids: [mgr.uid], memberUids: [emp.uid] });
check("org A creates a team led by its manager", ...is(r, 201));
const teamA = r.body?.id;
r = await call("PATCH", `/api/admin/teams/${teamA}`, ownerB.token, { name: "Stolen" });
check("org B can't edit org A's team (404)", ...is(r, 404));
r = await call("POST", "/api/admin/teams", ownerB.token, { name: "Sneaky", organizationId: orgA, leadUids: [], memberUids: [emp.uid] });
check("org B can't put org A's employee in a team, even naming org A (400)", ...is(r, 400));
r = await call("POST", "/api/admin/teams", ownerB.token, { name: "Own team", organizationId: orgA });
check("a body organizationId is ignored: team is created in org B", r.status === 201, `(got ${r.status})`);
r = await call("GET", "/api/admin/teams", ownerA.token);
check("…and does not appear in org A", r.status === 200 && !r.body.items.some(t => t.name === "Own team"), JSON.stringify(r.body?.items?.map(t => t.name)));
r = await call("GET", `/api/admin/attendance?view=daily&organizationId=${orgA}`, ownerB.token);
check("query organizationId can't switch tenant (only org B data)", r.status === 200 && !JSON.stringify(r.body).includes("acme.test"), `(got ${r.status})`);
r = await call("PATCH", `/api/platform/organizations/${orgB}`, ownerA.token, { status: "suspended" });
check("a company Super Admin isn't a platform admin (403)", ...is(r, 403));
r = await call("GET", "/api/platform/billing", ownerA.token);
check("company admins can't see platform-wide billing (403)", ...is(r, 403));

console.log("\n6. Roles in the staff panel");
r = await call("GET", "/api/employee/team", mgr.token);
check("manager sees the team they lead", r.status === 200 && r.body.members.some(m => m.uid === emp.uid), JSON.stringify(r.body)?.slice(0, 200));
r = await call("GET", "/api/employee/team", emp.token);
check("employee can't open the team view (403)", ...is(r, 403));
r = await call("POST", "/api/employee/team", mgr.token, { title: "Review PR", assigneeUids: [emp.uid] });
check("manager assigns a task to a team member (201)", ...is(r, 201));
r = await call("POST", "/api/employee/team", mgr.token, { title: "Do HR work", assigneeUids: [hr.uid] });
check("manager can't assign outside their team (403)", ...is(r, 403));
r = await call("GET", "/api/employee/tasks", emp.token);
check("employee sees the task assigned by their manager", r.status === 200 && r.body.tasks.some(t => t.title === "Review PR"), `(got ${r.status})`);
r = await call("GET", "/api/admin/employees", emp.token);
check("employee can't use admin APIs (403)", ...is(r, 403));

console.log("\n15-17. Existing attendance, GPS verification, dashboards");
r = await call("GET", "/api/employee/attendance", emp.token);
check("employee attendance API works", ...is(r, 200));
r = await call("GET", "/api/employee/dashboard", emp.token);
check("employee dashboard API works", ...is(r, 200));
r = await call("PATCH", "/api/admin/settings", ownerA.token, { company: { geofence: { enabled: true, latitude: 28.6139, longitude: 77.2090, radiusMeters: 200, maxAccuracyMeters: 100 } } });
check("owner turns on office GPS verification", ...is(r, 200));
await sleep(31_000); // company settings are cached for 30 s per server instance
r = await call("POST", "/api/monitoring/session/start", emp.token, { device: { deviceType: "desktop" } });
check("session start without a verified location is refused (428)", r.status === 428 && r.body?.code === "LOCATION_REQUIRED", `(got ${r.status} ${JSON.stringify(r.body)})`);
r = await call("POST", "/api/employee/location", emp.token, { latitude: 28.7000, longitude: 77.3000, accuracy: 20 });
check("location far from the office is recorded as outside", r.status === 200 && r.body?.status !== "verified", JSON.stringify(r.body));
r = await call("POST", "/api/employee/location", emp.token, { latitude: 28.6140, longitude: 77.2091, accuracy: 20 });
check("location inside the office is verified", r.status === 200 && r.body?.status === "verified", JSON.stringify(r.body));
r = await call("POST", "/api/monitoring/session/start", emp.token, { device: { deviceType: "desktop" } });
check("session starts after GPS verification", r.status === 200 || r.status === 201, `(got ${r.status} ${JSON.stringify(r.body)})`);
r = await call("GET", "/api/admin/attendance?view=daily", ownerA.token);
check("admin attendance shows the signed-in employee", r.status === 200 && JSON.stringify(r.body).includes(emp.claims.employeeId), `(got ${r.status})`);
r = await call("GET", "/api/admin/monitoring/overview", ownerB.token);
check("org B's monitoring shows none of org A's sessions", r.status === 200 && !JSON.stringify(r.body).includes(emp.claims.employeeId), `(got ${r.status})`);

console.log("\n15. Notifications are deleted 24 hours after being read");
const docExists = async path => (await fetch(`http://${FS}/v1/projects/${PROJECT}/databases/(default)/documents/${path}`, { headers: { Authorization: "Bearer owner" } })).status === 200;
const listMine = async () => (await call("GET", "/api/employee/notifications", emp.token)).body?.notifications || [];
r = await call("POST", "/api/employee/notifications", emp.token, { type: "idle", minutes: 15 });
check("employee reminder created", ...is(r, 201));
let idleN = (await listMine()).find(n => n.type === "idle");
check("…and listed as unread", idleN && !idleN.read, JSON.stringify(idleN));
r = await call("PATCH", `/api/employee/notifications/${idleN?.id}`, emp.token, { read: true });
check("marking it read succeeds", ...is(r, 200));
check("…and it is still there right after reading", (await listMine()).some(n => n.id === idleN?.id));
await seedDoc(`notifications/${idleN.id}`, { expireAt: new Date(Date.now() - 1000) }); // pretend 24 h have passed
check("after 24 h it is no longer listed", !(await listMine()).some(n => n.id === idleN.id));
check("…and is deleted from Firestore", !(await docExists(`notifications/${idleN.id}`)));
check("…leaving only a tombstone", await docExists(`notification_tombstones/${idleN.id}`));
await call("POST", "/api/employee/notifications", emp.token, { type: "idle", minutes: 15 });
check("the same keyed reminder is not raised again", !(await docExists(`notifications/${idleN.id}`)));
r = await call("POST", "/api/employee/notifications", emp.token, { type: "break", minutes: 40, breakType: "tea" });
const breakN = (await listMine()).find(n => n.type === "break");
await call("PATCH", `/api/employee/notifications/${breakN?.id}`, emp.token, { read: true });
await call("PATCH", `/api/employee/notifications/${breakN?.id}`, emp.token, { read: false });
await seedDoc(`notifications/${breakN.id}`, { expireAt: new Date(Date.now() - 1000) });
check("a notification marked unread again is kept", (await listMine()).some(n => n.id === breakN.id) && await docExists(`notifications/${breakN.id}`));
await call("PATCH", "/api/employee/notifications", emp.token, {});
await seedDoc(`notifications/${breakN.id}`, { expireAt: new Date(Date.now() - 1000) });
r = await call("POST", "/api/cron/notifications", null, undefined, { "x-cron-secret": "wrong" });
check("cleanup job refuses a wrong secret", r.status === 401 || r.status === 403, `(got ${r.status})`);
r = await call("POST", "/api/cron/notifications", null, undefined, { "x-cron-secret": CRON_SECRET });
check("cleanup job deletes expired notifications without anyone opening the list", r.status === 200 && r.body?.deleted?.notifications >= 1 && !(await docExists(`notifications/${breakN.id}`)), JSON.stringify(r.body));

console.log("\n16. Master Admin panel");
{
  const su = await fetch(`http://${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "master@platform.test", password: PW, returnSecureToken: true }) }).then(x => x.json());
  await fetch(`http://${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:update`, { method: "POST", headers: { Authorization: "Bearer owner", "Content-Type": "application/json" }, body: JSON.stringify({ localId: su.localId, customAttributes: JSON.stringify({ platformAdmin: true }) }) });
  const master = await signIn("master@platform.test", PW);
  r = await call("GET", "/api/platform/master", ownerA.token);
  check("a company Super Admin can't open the Master Admin data (403)", ...is(r, 403));
  r = await call("GET", "/api/platform/master", emp.token);
  check("an employee can't open the Master Admin data (403)", ...is(r, 403));
  r = await call("GET", "/api/platform/master", master.token);
  const rowA = r.body?.rows?.find(x => x.organizationId === orgA);
  check("master admin without any organization sees every company", r.status === 200 && !!rowA && r.body.rows.some(x => x.organizationId === orgB), `(got ${r.status})`);
  check("…with org A's employee count and plan", rowA?.seatsUsed >= 3 && rowA?.planId && rowA?.members > rowA?.seatsUsed, JSON.stringify(rowA));
  check("…and platform totals", r.body?.stats?.companies >= 2 && r.body?.stats?.employees >= rowA?.seatsUsed, JSON.stringify(r.body?.stats));
  r = await call("GET", `/api/platform/organizations/${orgA}`, master.token);
  check("master admin lists org A's people", r.status === 200 && r.body.members.some(m => m.email === "emp@acme.test"), `(got ${r.status})`);
  r = await call("GET", `/api/platform/organizations/${orgA}`, ownerB.token);
  check("…a company admin can't (403)", ...is(r, 403));
  r = await call("GET", `/api/platform/billing/companies/${orgA}`, master.token);
  check("master admin opens a company's billing detail", ...is(r, 200));
  r = await call("GET", "/api/admin/me", master.token);
  check("master admin isn't let into a company's admin APIs", r.status === 403, `(got ${r.status})`);
}

console.log("\n17. Device / network (IP address) lock");
{
  const OFFICE = "203.0.113.5", HOME = "198.51.100.9";
  const as = (ip, path = "/api/auth/check") => call("GET", path, emp.token, undefined, { "x-forwarded-for": ip });
  r = await call("PATCH", `/api/admin/employees/${emp.uid}`, hr.token, { allowedIps: [OFFICE] });
  check("HR can't set allowed IPs (Super Admin only)", ...is(r, 403));
  r = await call("PATCH", `/api/admin/employees/${emp.uid}`, ownerA.token, { allowedIps: ["300.1.1.1"] });
  check("an invalid IP address is refused (400)", ...is(r, 400));
  r = await call("PATCH", `/api/admin/employees/${ownerA.uid}`, ownerA.token, { allowedIps: [OFFICE] });
  check("a Super Admin can't lock their own account", ...is(r, 400));
  r = await call("PATCH", `/api/admin/employees/${emp.uid}`, ownerA.token, { allowedIps: [OFFICE, " 203.0.113.5 ", "192.0.2.0/24"] });
  check("Super Admin locks the employee to the office IP and a range", ...is(r, 200));
  r = await call("GET", `/api/admin/employees/${emp.uid}`, ownerA.token);
  check("…saved normalized and de-duplicated", JSON.stringify(r.body?.employee?.allowedIps) === JSON.stringify([OFFICE, "192.0.2.0/24"]), JSON.stringify(r.body?.employee?.allowedIps));
  r = await as(OFFICE);
  check("employee on the office network gets in", r.status === 200 && r.body.ip === OFFICE, JSON.stringify(r.body));
  r = await as("192.0.2.77", "/api/employee/dashboard");
  check("…and from inside the allowed range", ...is(r, 200));
  r = await as(HOME);
  check("employee on another network is blocked with the IP shown", r.status === 403 && r.body?.code === "IP_NOT_ALLOWED" && r.body?.ip === HOME, JSON.stringify(r.body));
  r = await as(HOME, "/api/employee/dashboard");
  check("…on every API, not only the login check", r.status === 403 && r.body?.code === "IP_NOT_ALLOWED", `(got ${r.status})`);
  r = await as(`${OFFICE}, ${HOME}`);
  check("a forged X-Forwarded-For entry doesn't bypass the lock", r.status === 403 && r.body?.ip === HOME, JSON.stringify(r.body));
  await sleep(1500);
  r = await call("GET", "/api/admin/notifications", ownerA.token);
  check("admins get a security alert about the blocked network", r.status === 200 && r.body.items.some(n => n.type === "security" && n.body.includes(HOME)), JSON.stringify(r.body?.items?.map(n => n.title)));
  r = await call("GET", `/api/admin/employees/${emp.uid}`, ownerA.token);
  check("the employee's last used IP is recorded for the admin", r.body?.employee?.lastIp === OFFICE, JSON.stringify(r.body?.employee?.lastIp));
  r = await call("PATCH", `/api/admin/employees/${emp.uid}`, ownerA.token, { allowedIps: ["2401:4900:8f5c:54d4::/64"] });
  check("Super Admin allows a whole IPv6 network (/64)", ...is(r, 200));
  r = await as("2401:4900:8f5c:54d4:14dc:1cee:50a5:8528");
  check("…a device on it gets in, even with a rotating IPv6 address", ...is(r, 200));
  r = await as("2401:4900:8f5c:54d5::1");
  check("…a different IPv6 network is blocked", r.status === 403 && r.body?.code === "IP_NOT_ALLOWED", `(got ${r.status})`);
  r = await call("PATCH", `/api/admin/employees/${emp.uid}`, ownerA.token, { allowedIps: [] });
  r = await as(HOME);
  check("clearing the list allows any network again", r.status === 200, `(got ${r.status})`);
}

console.log("\n11-14. Billing: webhook signature, duplicates, expiry");
const event = JSON.stringify({ event: "order.paid", payload: {}, created_at: Math.floor(Date.now() / 1000) });
r = await call("POST", "/api/webhooks/razorpay", null, event, { "x-razorpay-signature": "0".repeat(64), "x-razorpay-event-id": "evt_bad" });
check("webhook with an invalid signature is rejected (400)", ...is(r, 400));
const sig = createHmac("sha256", WEBHOOK_SECRET).update(event).digest("hex");
const r1 = await call("POST", "/api/webhooks/razorpay", null, event, { "x-razorpay-signature": sig, "x-razorpay-event-id": "evt_dup_1" });
const r2 = await call("POST", "/api/webhooks/razorpay", null, event, { "x-razorpay-signature": sig, "x-razorpay-event-id": "evt_dup_1" });
check("duplicate webhook event is acknowledged without reprocessing", r1.status === 200 && r2.status === 200 && r2.body?.duplicate === true, `${r1.status} ${JSON.stringify(r1.body)} / ${r2.status} ${JSON.stringify(r2.body)}`);
r = await call("POST", "/api/billing/verify", ownerA.token, { razorpay_payment_id: "pay_FAKE123456", razorpay_subscription_id: "sub_FAKE123456", razorpay_signature: "f".repeat(64) });
check("checkout verification with a forged signature doesn't activate anything", r.status >= 400, `(got ${r.status})`);
await seedDoc(`companies/${orgB}`, { subscriptionStatus: "cancelled", currentPeriodEnd: new Date(Date.now() - 86400_000) });
await sleep(16_000);
r = await call("GET", "/api/admin/dashboard", ownerB.token);
check("expired subscription restricts paid features (402)", ...is(r, 402));
r = await call("GET", "/api/billing/subscription", ownerB.token);
check("…while billing stays reachable for recovery", ...is(r, 200));
r = await call("GET", "/api/admin/employees?lite=1", ownerB.token);
check("…and no organization data was deleted", r.status === 200 && r.body.items.length >= 1, `(got ${r.status})`);

console.log(`\n${pass} passed, ${fail} failed`);
stop();
process.exit(fail ? 1 : 0);
