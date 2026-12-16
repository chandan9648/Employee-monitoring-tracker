// Usage: node scripts/set-claims.mjs <email> <role> <organizationId> [employeeId]
// Example: node scripts/set-claims.mjs someone@example.com admin org_001
// Sets Firebase Auth custom claims using the service account from .env.local.
import { readFileSync } from "node:fs";
import { cert, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";

const env = {};
for (const line of readFileSync(new URL("../.env.local", import.meta.url), "utf8").split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
  if (!m) continue;
  let v = m[2];
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
  env[m[1]] = v;
}

const [email, role, organizationId, employeeId] = process.argv.slice(2);
const ROLES = ["super_admin", "admin", "hr", "manager", "employee"];
if (!email || !ROLES.includes(role) || !organizationId) {
  console.error("Usage: node scripts/set-claims.mjs <email> <super_admin|admin|hr|manager|employee> <organizationId> [employeeId]");
  process.exit(1);
}

initializeApp({
  credential: cert({
    projectId: env.FIREBASE_PROJECT_ID,
    clientEmail: env.FIREBASE_CLIENT_EMAIL,
    privateKey: env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n")
  })
});

const auth = getAuth();
const user = await auth.getUserByEmail(email);
const claims = { role, organizationId, ...(employeeId ? { employeeId } : {}) };
await auth.setCustomUserClaims(user.uid, claims);
console.log(`Set claims for ${email} (uid ${user.uid}):`, claims);
console.log("The user must sign out and sign in again (or refresh the ID token) for the claims to apply.");
