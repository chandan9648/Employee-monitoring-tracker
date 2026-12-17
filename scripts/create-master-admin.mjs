// Creates (or updates) the Master Admin login for the SaaS operator: Firebase Auth account + `platformAdmin` claim.
// The password is read from the environment so it never lands in shell scripts or Git:
//   MASTER_ADMIN_PASSWORD='…' node scripts/create-master-admin.mjs <email>
// - New account: created with that password, email marked verified.
// - Existing account: its password is replaced, other claims (role, organization) are kept, platformAdmin added.
// Sign in at /login; Master Admins land on /master. Remove with: node scripts/set-claims.mjs <email> --platform-admin off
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

const email = (process.argv[2] || "").trim().toLowerCase();
const password = process.env.MASTER_ADMIN_PASSWORD || "";
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 8) {
  console.error("Usage: MASTER_ADMIN_PASSWORD='<at least 8 characters>' node scripts/create-master-admin.mjs <email>");
  process.exit(1);
}

initializeApp({ credential: cert({ projectId: env.FIREBASE_PROJECT_ID, clientEmail: env.FIREBASE_CLIENT_EMAIL, privateKey: env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n") }) });
const auth = getAuth();

let user = await auth.getUserByEmail(email).catch(e => { if (e.code === "auth/user-not-found") return null; throw e; });
if (user) {
  user = await auth.updateUser(user.uid, { password, emailVerified: true, disabled: false });
  console.log(`Updated existing account ${email} (uid ${user.uid}): password replaced.`);
} else {
  user = await auth.createUser({ email, password, emailVerified: true, displayName: "Master Admin" });
  console.log(`Created account ${email} (uid ${user.uid}).`);
}
const claims = { ...(user.customClaims || {}), platformAdmin: true };
await auth.setCustomUserClaims(user.uid, claims);
await auth.revokeRefreshTokens(user.uid); // old sessions must sign in again with the new password and claims
console.log("Claims:", claims);
console.log("Sign in at /login — Master Admins open /master.");
