// Usage: node scripts/set-claims.mjs <email> <role> <organizationId> [employeeId]
// Example: node scripts/set-claims.mjs someone@example.com admin org_001
// Platform (SaaS operator) admin, keeps the user's other claims:
//   node scripts/set-claims.mjs <email> --platform-admin [on|off]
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
const platformMode = role === "--platform-admin";
const ROLES = ["super_admin", "admin", "hr", "manager", "tech", "employee"];
if (!email || (!platformMode && (!ROLES.includes(role) || !organizationId)) || (platformMode && organizationId && !["on", "off"].includes(organizationId))) {
  console.error("Usage: node scripts/set-claims.mjs <email> <super_admin|admin|hr|manager|tech|employee> <organizationId> [employeeId]");
  console.error("       node scripts/set-claims.mjs <email> --platform-admin [on|off]");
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
let claims;
if (platformMode) {
  // Platform admins see every company's billing (Platform Admin page). Keep role/organization claims as they are.
  const rest = { ...(user.customClaims || {}) };
  delete rest.platformAdmin;
  claims = organizationId === "off" ? rest : { ...rest, platformAdmin: true };
} else {
  // Keep an existing platformAdmin flag when the role changes.
  claims = { role, organizationId, ...(employeeId ? { employeeId } : {}), ...(user.customClaims?.platformAdmin ? { platformAdmin: true } : {}) };
}
await auth.setCustomUserClaims(user.uid, claims);
console.log(`Set claims for ${email} (uid ${user.uid}):`, claims);
console.log("The user must sign out and sign in again (or refresh the ID token) for the claims to apply.");
