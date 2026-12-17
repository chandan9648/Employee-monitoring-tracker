// Multi-tenant migration for data created before self-service signup.
//
//   node scripts/migrate-organizations.mjs            # dry run: report only, writes nothing
//   node scripts/migrate-organizations.mjs --apply    # back up, then create the missing organization records
//
// What it does:
//  1. Finds every organization ID in use (Auth custom claims, company_settings, companies).
//  2. Audits every tenant collection for documents WITHOUT an organizationId, or with one that no known organization
//     uses. These are only reported — never reassigned automatically. Fix them by hand once the owner is known.
//  3. With --apply: writes a JSON backup of the documents it is about to touch to scripts/backups/, then creates
//     organizations/{id} and organization_registry entries for organizations that don't have them, and re-reads them
//     to validate. Existing data documents are never modified or deleted.
// Uses the service account from .env.local (same as set-claims.mjs). Run against a staging project first.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { cert, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { normalizeOrgName } from "../src/lib/organization/validation.ts";
import { registryKey } from "../src/lib/organization/core.ts";

const APPLY = process.argv.includes("--apply");
const env = {};
for (const line of readFileSync(new URL("../.env.local", import.meta.url), "utf8").split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
  if (!m) continue;
  let v = m[2];
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
  env[m[1]] = v;
}
initializeApp({ credential: cert({ projectId: env.FIREBASE_PROJECT_ID, clientEmail: env.FIREBASE_CLIENT_EMAIL, privateKey: env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n") }) });
const auth = getAuth(), db = getFirestore();

/** Collections whose documents carry an organizationId field. */
const TENANT_COLLECTIONS = [
  "employees", "employee_sessions", "activity_batches", "activity_summaries", "attendance", "attendance_corrections", "employee_breaks",
  "employee_tasks", "leave_requests", "notifications", "departments", "holidays", "shifts", "location_verifications", "support_tickets", "audit_logs"
];

console.log(`Project ${env.FIREBASE_PROJECT_ID} — ${APPLY ? "APPLY" : "dry run"}\n`);

// 1. Organizations in use, with their Auth members.
const members = new Map(); // org -> [{uid,email,role}]
let pageToken;
do {
  const page = await auth.listUsers(1000, pageToken);
  for (const u of page.users) {
    const org = u.customClaims?.organizationId;
    if (!org) continue;
    if (!members.has(org)) members.set(org, []);
    members.get(org).push({ uid: u.uid, email: u.email || "", role: u.customClaims?.role || "employee", created: u.metadata.creationTime });
  }
  pageToken = page.pageToken;
} while (pageToken);
const [settingsSnap, companiesSnap] = await Promise.all([db.collection("company_settings").get(), db.collection("companies").get()]);
const orgIds = new Set([...members.keys(), ...settingsSnap.docs.map(d => d.id), ...companiesSnap.docs.map(d => d.id)]);
console.log(`Organizations in use: ${[...orgIds].join(", ") || "(none)"}`);
for (const org of orgIds) console.log(`  ${org}: ${(members.get(org) || []).length} Auth accounts, ${(members.get(org) || []).filter(m => m.role === "super_admin").length} super_admin`);

// 2. Audit tenant collections (read-only).
console.log("\nTenant data audit (documents are never changed by this script):");
const problems = [];
for (const name of TENANT_COLLECTIONS) {
  let missing = 0, unknown = 0, total = 0, last = null;
  for (;;) {
    let q = db.collection(name).orderBy("__name__").select("organizationId").limit(2000);
    if (last) q = q.startAfter(last);
    const snap = await q.get();
    if (snap.empty) break;
    for (const d of snap.docs) {
      total++;
      const org = d.get("organizationId");
      if (!org) { missing++; if (problems.length < 200) problems.push(`${name}/${d.id}: no organizationId`); }
      else if (!orgIds.has(org)) { unknown++; if (problems.length < 200) problems.push(`${name}/${d.id}: unknown organization ${org}`); }
    }
    last = snap.docs[snap.docs.length - 1];
  }
  console.log(`  ${name.padEnd(24)} ${String(total).padStart(7)} docs  ${missing ? `${missing} WITHOUT organizationId` : "ok"}${unknown ? `, ${unknown} with an unknown organization` : ""}`);
}
if (problems.length) {
  console.log("\nDocuments needing a manual owner decision (first 200):");
  for (const p of problems) console.log(`  - ${p}`);
}

// 3. Organization records to create.
const plan = [];
for (const org of orgIds) {
  const existing = await db.collection("organizations").doc(org).get();
  if (existing.exists) continue;
  const settings = settingsSnap.docs.find(d => d.id === org)?.data() || {};
  const company = companiesSnap.docs.find(d => d.id === org)?.data() || {};
  const name = settings.company?.name || company.companyName || "";
  const owners = (members.get(org) || []).filter(m => m.role === "super_admin").sort((a, b) => String(a.created).localeCompare(String(b.created)));
  plan.push({ org, name, normalized: name ? normalizeOrgName(name) : "", owner: owners[0] || null, email: settings.company?.email || owners[0]?.email || "" });
}
console.log(`\norganizations/{id} records to create: ${plan.length}`);
for (const p of plan) console.log(`  ${p.org}: name "${p.name || "(none — set it in Organization Profile later)"}", owner ${p.owner ? p.owner.email : "(no super_admin found)"}`);

if (!APPLY) { console.log("\nDry run only. Re-run with --apply to back up and create the records above."); process.exit(0); }

// Backup of everything this run may write (the target docs, so a restore can put them back exactly).
const backup = { at: new Date().toISOString(), project: env.FIREBASE_PROJECT_ID, docs: {} };
for (const p of plan) {
  for (const ref of [db.collection("organizations").doc(p.org), ...(p.normalized ? [db.collection("organization_registry").doc(registryKey(p.normalized))] : [])]) {
    const s = await ref.get();
    backup.docs[ref.path] = s.exists ? s.data() : null;
  }
}
mkdirSync(new URL("./backups/", import.meta.url), { recursive: true });
const file = new URL(`./backups/organizations-${Date.now()}.json`, import.meta.url);
writeFileSync(file, JSON.stringify(backup, null, 2));
console.log(`\nBackup written: ${file.pathname}`);

for (const p of plan) {
  await db.runTransaction(async tx => {
    const regRef = p.normalized ? db.collection("organization_registry").doc(registryKey(p.normalized)) : null;
    const reg = regRef ? await tx.get(regRef) : null;
    tx.set(db.collection("organizations").doc(p.org), {
      organizationId: p.org, organizationName: p.name, normalizedOrganizationName: p.normalized, ownerId: p.owner?.uid || null, email: p.email,
      mobileNumber: "", industry: "", companySize: "", status: "active", migratedAt: FieldValue.serverTimestamp(), createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp()
    }, { merge: true });
    if (regRef && reg && !reg.exists) tx.set(regRef, { organizationId: p.org, normalizedName: p.normalized, status: "active", ownerId: p.owner?.uid || null, createdAt: FieldValue.serverTimestamp() });
    else if (reg?.exists && reg.data().organizationId !== p.org) console.warn(`  ! name "${p.name}" is already registered to ${reg.data().organizationId}; ${p.org} keeps its record without a registry entry`);
  });
}

// Validation.
let ok = 0;
for (const p of plan) { const s = await db.collection("organizations").doc(p.org).get(); if (s.exists && s.data().organizationId === p.org) ok++; else console.error(`  ✗ ${p.org} was not created`); }
console.log(`\nValidated ${ok}/${plan.length} organization records.${problems.length ? " Data documents listed above still need a manual owner decision." : ""}`);
process.exit(ok === plan.length ? 0 : 1);
