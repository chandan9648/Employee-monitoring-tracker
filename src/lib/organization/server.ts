import "server-only";
import { randomBytes } from "node:crypto";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import type { UserRecord } from "firebase-admin/auth";
import { adminAuth, db } from "@/lib/firebase/admin";
import { toMs } from "@/lib/monitoring/members";
import { type UserContext } from "@/lib/monitoring/auth";
import { companyRef, directory, invalidateCompany, invalidateDirectory } from "@/lib/admin/server";
import { ROLE_LABELS, TEAM_LEAD_ROLES } from "@/lib/admin/permissions";
import { countsTowardSeats } from "@/lib/billing/core";
import { companyBillingRef, invalidateBilling } from "@/lib/billing/state";
import { releaseSeat, reserveSeat } from "@/lib/billing/server";
import { INVITE_TTL_MS, type SignupInput, canInviteRole, inviteSecretMatches, inviteState, inviteeClaims, mintInviteToken, newOrganizationId, ownerClaims, normalizeOrgName, parseInviteToken, registryKey } from "@/lib/organization/core";
import { orgRef, invalidateOrganizationStatus } from "@/lib/organization/status";
import { appUrl, emailConfigured, inviteEmail, sendEmail } from "@/lib/email";

export { orgRef };
export const registryRef = (key: string) => db.collection("organization_registry").doc(key);
export const invitesCol = (org: string) => orgRef(org).collection("invitations");
export const teamsCol = (org: string) => orgRef(org).collection("teams");

/** Departments every new organization starts with (editable/removable afterwards). */
const DEFAULT_DEPARTMENTS = ["Management", "Human Resources", "Technology", "Operations"];
/** A registry entry left "pending" longer than this by a crashed signup no longer blocks the name. */
const PENDING_TTL_MS = 10 * 60_000;

function orgAudit(org: string, actor: { uid: string; name?: string | null; email?: string | null; role: string }, action: string, target: { type: string; id: string; name?: string | null }, details: Record<string, unknown> = {}, ip: string | null = null) {
  return db.collection("audit_logs").add({
    organizationId: org, actorUid: actor.uid, actorName: actor.name || actor.email || actor.uid, actorEmail: actor.email || null, actorRole: actor.role,
    action, category: action.split(".")[0], targetType: target.type, targetId: target.id, targetUid: target.type === "user" ? target.id : null,
    targetEmployeeId: null, targetName: target.name || null, result: "success", details, ip, userAgent: "", at: FieldValue.serverTimestamp()
  }).catch(e => console.error("audit write failed", e));
}

// ---------- employee IDs ----------

/** Next sequential employee ID (EMP0001…), unique within the organization. */
export async function allocateEmployeeId(org: string, taken?: Set<string>) {
  const used = taken || new Set((await directory(org)).map(e => e.employeeId));
  const ref = companyRef(org);
  for (let tries = 0; tries < 50; tries++) {
    const seq = await db.runTransaction(async tx => {
      const n = ((await tx.get(ref)).data()?.employeeSeq || 0) + 1;
      tx.set(ref, { employeeSeq: n }, { merge: true });
      return n;
    });
    const code = `EMP${String(seq).padStart(4, "0")}`;
    if (!used.has(code)) { invalidateCompany(org); return code; }
  }
  throw new Error("CONFLICT: Could not generate an employee ID");
}

// ---------- signup ----------

const authCode = (e: unknown) => (e as { code?: string })?.code || "";

/**
 * Registers a new organization and its owner:
 * 1. reserves the normalized name in organization_registry (transaction, so two signups can't take one name),
 * 2. creates the Firebase Auth user, 3. sets claims {organizationId, role: super_admin, verifyEmail},
 * 4. writes the organization, settings, billing record, membership and default departments in one batch.
 * Any failure undoes the earlier steps, so no half-created tenant or orphan login is left behind.
 */
export async function createOrganization(input: SignupInput, ip: string | null) {
  const normalized = normalizeOrgName(input.organizationName);
  const key = registryKey(normalized);
  const exists = await adminAuth.getUserByEmail(input.email).then(() => true, e => { if (authCode(e) === "auth/user-not-found") return false; throw e; });
  if (exists) throw new Error("CONFLICT: An account with this email already exists. Sign in instead, or use another email.");

  const organizationId = newOrganizationId();
  await db.runTransaction(async tx => {
    const r = await tx.get(registryRef(key));
    const x = r.data();
    if (r.exists && !(x?.status === "pending" && Date.now() - (toMs(x.createdAt) || 0) > PENDING_TTL_MS)) {
      throw new Error("CONFLICT: An organization with this name is already registered. If it is yours, ask its Super Admin to invite you.");
    }
    tx.set(registryRef(key), { organizationId, normalizedName: normalized, status: "pending", createdAt: Timestamp.now() });
  });

  let created: UserRecord | null = null;
  try {
    try {
      created = await adminAuth.createUser({ email: input.email, password: input.password, displayName: input.fullName, emailVerified: false });
    } catch (e) {
      if (authCode(e) === "auth/email-already-exists") throw new Error("CONFLICT: An account with this email already exists. Sign in instead, or use another email.");
      if (authCode(e) === "auth/invalid-password") throw new Error("BAD_REQUEST: Password is not strong enough");
      throw e;
    }
    const uid = created.uid;
    const claims = ownerClaims(organizationId);
    const employeeId = claims.employeeId;
    await adminAuth.setCustomUserClaims(uid, claims);

    const now = FieldValue.serverTimestamp();
    const batch = db.batch();
    batch.set(orgRef(organizationId), {
      organizationId, organizationName: input.organizationName, normalizedOrganizationName: normalized, ownerId: uid,
      email: input.email, mobileNumber: input.mobileNumber, website: input.website, industry: input.industry, address: input.address,
      companySize: input.companySize, status: "active", termsAcceptedAt: now, signupIp: ip, createdAt: now, updatedAt: now
    });
    batch.update(registryRef(key), { status: "active", ownerId: uid, activatedAt: now });
    batch.set(companyRef(organizationId), {
      company: { name: input.organizationName, legalName: "", email: input.email, phone: input.mobileNumber, website: input.website, address: input.address },
      industry: input.industry, companySize: input.companySize, employeeSeq: 1, directorySyncedAt: now
    }, { merge: true });
    batch.set(companyBillingRef(organizationId), { companyId: organizationId, companyName: input.organizationName, ownerId: uid, subscriptionStatus: "none", billingEnforced: true, createdAt: now, updatedAt: now }, { merge: true });
    batch.set(db.collection("employees").doc(uid), {
      uid, employeeId, organizationId, name: input.fullName, email: input.email, phone: input.mobileNumber, role: "super_admin",
      department: "Management", designation: "Owner", active: true, invitedBy: null, createdBy: uid, createdAt: now, updatedAt: now
    });
    for (const name of DEFAULT_DEPARTMENTS) {
      batch.set(db.collection("departments").doc(), { organizationId, name, description: "", headUid: name === "Management" ? uid : null, designations: [], createdBy: uid, createdAt: now });
    }
    await batch.commit();
    await orgAudit(organizationId, { uid, name: input.fullName, email: input.email, role: "super_admin" }, "organization.create", { type: "organization", id: organizationId, name: input.organizationName }, { industry: input.industry, companySize: input.companySize }, ip);
    return { organizationId, uid };
  } catch (e) {
    // Roll back: remove the login and free the name (data docs are written in the single batch above, which is atomic).
    if (created) await adminAuth.deleteUser(created.uid).catch(err => console.error("signup rollback (user) failed", err));
    await registryRef(key).delete().catch(err => console.error("signup rollback (registry) failed", err));
    throw e;
  }
}

/**
 * Keeps organizations/{id} and the name registry in step with a renamed company (the ID never changes).
 * The new name must not belong to another organization.
 */
export async function renameOrganization(org: string, newName: string) {
  const normalized = normalizeOrgName(newName);
  if (!normalized) throw new Error("BAD_REQUEST: Organization name must contain letters or digits");
  await db.runTransaction(async tx => {
    const o = await tx.get(orgRef(org));
    const oldNorm = o.data()?.normalizedOrganizationName as string | undefined;
    const target = await tx.get(registryRef(registryKey(normalized)));
    if (target.exists && target.data()?.organizationId !== org) throw new Error("CONFLICT: Another organization is already registered with this name");
    if (oldNorm && oldNorm !== normalized) tx.delete(registryRef(registryKey(oldNorm)));
    tx.set(registryRef(registryKey(normalized)), { organizationId: org, normalizedName: normalized, status: "active", updatedAt: Timestamp.now() }, { merge: true });
    tx.set(orgRef(org), { organizationId: org, organizationName: newName, normalizedOrganizationName: normalized, updatedAt: Timestamp.now() }, { merge: true });
    tx.set(companyBillingRef(org), { companyName: newName }, { merge: true });
  });
  invalidateBilling(org);
}

export async function setOrganizationStatus(org: string, status: "active" | "suspended") {
  await orgRef(org).set({ organizationId: org, status, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  invalidateOrganizationStatus(org);
}

export async function organizationProfile(org: string) {
  const [o, c] = await Promise.all([orgRef(org).get(), companyRef(org).get()]);
  const x = o.data() || {}, s = c.data() || {};
  return {
    organizationId: org, organizationName: x.organizationName || s.company?.name || "", status: x.status || "active", ownerId: x.ownerId || null,
    industry: x.industry ?? s.industry ?? "", companySize: x.companySize ?? s.companySize ?? "", createdAt: toMs(x.createdAt)
  };
}

// ---------- invitations ----------

export type InviteInput = { email: string; name: string; role: string; department: string; designation: string };
export type InviteRow = { id: string; email: string; name: string; role: string; department: string; designation: string; status: string; delivery: string; invitedByName: string; createdAt: number | null; expiresAt: number | null; acceptedAt: number | null };

function toInviteRow(id: string, x: FirebaseFirestore.DocumentData): InviteRow {
  const expiresAt = toMs(x.expiresAt);
  return {
    id, email: x.email, name: x.name || "", role: x.role, department: x.department || "", designation: x.designation || "",
    status: inviteState({ status: x.status, expiresAt }), delivery: x.delivery || "link", invitedByName: x.invitedByName || "",
    createdAt: toMs(x.createdAt), expiresAt, acceptedAt: toMs(x.acceptedAt)
  };
}

export async function listInvites(org: string) {
  const snap = await invitesCol(org).orderBy("createdAt", "desc").limit(300).get();
  return snap.docs.map(d => toInviteRow(d.id, d.data()));
}

const inviteId = () => { const b = randomBytes(20), a = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"; let s = ""; for (const x of b) s += a[x % a.length]; return s; };

async function deliverInvite(org: string, inviter: UserContext, invite: { email: string; role: string; expiresAt: number }, token: string, origin: string) {
  const link = `${appUrl(origin)}/invite?token=${encodeURIComponent(token)}`;
  const organizationName = (await organizationProfile(org)).organizationName || "your organization";
  const m = inviteEmail({ organizationName, inviterName: inviter.name || inviter.email || "Your admin", roleLabel: ROLE_LABELS[invite.role] || invite.role, link, expiresAt: invite.expiresAt });
  const emailed = emailConfigured() ? await sendEmail(invite.email, m.subject, m.text, m.html) : false;
  return { link, emailed };
}

/**
 * Creates an expiring invitation in the caller's organization. Role and organization come from the verified caller,
 * and the role must be one the caller may assign. Returns the link once (only its hash is stored).
 */
export async function createInvite(inviter: UserContext, input: InviteInput, origin: string) {
  const org = inviter.organizationId;
  if (!canInviteRole(inviter.role, input.role)) throw new Error("FORBIDDEN");
  const existing = await adminAuth.getUserByEmail(input.email).catch(e => { if (authCode(e) === "auth/user-not-found") return null; throw e; });
  if (existing) {
    throw new Error(existing.customClaims?.organizationId === org
      ? "CONFLICT: This person already has an account in your organization."
      : "CONFLICT: This email already has a Work Pulse Analyzer account. Ask them to use another email address.");
  }
  const open = await invitesCol(org).where("email", "==", input.email).where("status", "==", "pending").get();
  if (open.docs.some(d => inviteState({ status: "pending", expiresAt: toMs(d.data().expiresAt) }) === "pending")) {
    throw new Error("CONFLICT: This email already has a pending invitation. Resend or revoke it instead.");
  }
  const id = inviteId();
  const { token, secretHash } = mintInviteToken(org, id);
  const expiresAt = Date.now() + INVITE_TTL_MS;
  await invitesCol(org).doc(id).set({
    organizationId: org, email: input.email, name: input.name, role: input.role, department: input.department, designation: input.designation,
    status: "pending", secretHash, invitedBy: inviter.uid, invitedByName: inviter.name || inviter.email || "", delivery: "link",
    createdAt: FieldValue.serverTimestamp(), expiresAt: Timestamp.fromMillis(expiresAt), acceptedAt: null, acceptedUid: null
  });
  const { link, emailed } = await deliverInvite(org, inviter, { email: input.email, role: input.role, expiresAt }, token, origin);
  if (emailed) await invitesCol(org).doc(id).update({ delivery: "email" });
  return { id, link, emailed, expiresAt };
}

/** New secret and expiry for a pending/expired invitation (the old link stops working). */
export async function resendInvite(inviter: UserContext, id: string, origin: string) {
  const org = inviter.organizationId;
  const ref = invitesCol(org).doc(id);
  const snap = await ref.get();
  if (!snap.exists) throw new Error("NOT_FOUND");
  const x = snap.data()!;
  if (x.status === "accepted" || x.status === "revoked") throw new Error("CONFLICT: This invitation can no longer be resent");
  if (!canInviteRole(inviter.role, x.role)) throw new Error("FORBIDDEN");
  const { token, secretHash } = mintInviteToken(org, id);
  const expiresAt = Date.now() + INVITE_TTL_MS;
  await ref.update({ secretHash, status: "pending", expiresAt: Timestamp.fromMillis(expiresAt), resentAt: FieldValue.serverTimestamp(), delivery: "link" });
  const { link, emailed } = await deliverInvite(org, inviter, { email: x.email, role: x.role, expiresAt }, token, origin);
  if (emailed) await ref.update({ delivery: "email" });
  return { id, link, emailed, expiresAt, email: x.email as string };
}

export async function revokeInvite(inviter: UserContext, id: string) {
  const ref = invitesCol(inviter.organizationId).doc(id);
  const x = (await ref.get()).data();
  if (!x) throw new Error("NOT_FOUND");
  if (!canInviteRole(inviter.role, x.role)) throw new Error("FORBIDDEN");
  if (x.status === "accepted") throw new Error("CONFLICT: Already accepted — deactivate the account instead");
  await ref.update({ status: "revoked", revokedBy: inviter.uid, revokedAt: FieldValue.serverTimestamp() });
  return x as { email: string; role: string };
}

/** Finds the invitation a token points to and checks its secret; the organization comes from the stored record. */
async function loadInvite(token: string) {
  const t = parseInviteToken(token);
  if (!t) throw new Error("BAD_REQUEST: This invitation link is invalid");
  const ref = invitesCol(t.organizationId).doc(t.inviteId);
  const snap = await ref.get();
  const x = snap.data();
  if (!x || x.organizationId !== t.organizationId || !inviteSecretMatches(t.secret, x.secretHash)) throw new Error("BAD_REQUEST: This invitation link is invalid");
  return { ref, org: t.organizationId, x };
}

export async function previewInvite(token: string) {
  const { org, x } = await loadInvite(token);
  const state = inviteState({ status: x.status, expiresAt: toMs(x.expiresAt) });
  const profile = await organizationProfile(org);
  return { state, email: x.email as string, name: (x.name || "") as string, role: x.role as string, roleLabel: ROLE_LABELS[x.role] || x.role, organizationName: profile.organizationName, expiresAt: toMs(x.expiresAt) };
}

const ACCEPT_LOCK_MS = 2 * 60_000;

/**
 * Accepts an invitation: creates the login for the invited email with the invited role in the inviting organization.
 * The invitation is locked in a transaction first, so one link creates at most one account; the employee limit is
 * enforced with the same seat reservation as manual employee creation.
 */
export async function acceptInvite(token: string, name: string, password: string) {
  const { ref, org, x } = await loadInvite(token);
  await db.runTransaction(async tx => {
    const cur = (await tx.get(ref)).data()!;
    const state = inviteState({ status: cur.status, expiresAt: toMs(cur.expiresAt) });
    if (state !== "pending") throw new Error(`CONFLICT: This invitation is ${state}`);
    if ((toMs(cur.acceptLockUntil) || 0) > Date.now()) throw new Error("CONFLICT: This invitation is already being accepted");
    tx.update(ref, { acceptLockUntil: Timestamp.fromMillis(Date.now() + ACCEPT_LOCK_MS) });
  });
  const seat = countsTowardSeats({ role: x.role }) ? await reserveSeat(org).catch(async e => { await ref.update({ acceptLockUntil: null }); throw e; }) : null;
  let created: UserRecord | null = null;
  try {
    const employeeId = await allocateEmployeeId(org);
    try {
      created = await adminAuth.createUser({ email: x.email, password, displayName: name, emailVerified: x.delivery === "email" });
    } catch (e) {
      if (authCode(e) === "auth/email-already-exists") throw new Error("CONFLICT: An account with this email already exists. Sign in instead.");
      if (authCode(e) === "auth/invalid-password") throw new Error("BAD_REQUEST: Password must be at least 8 characters");
      throw e;
    }
    const uid = created.uid;
    await adminAuth.setCustomUserClaims(uid, inviteeClaims({ organizationId: org, role: x.role }, employeeId));
    const now = FieldValue.serverTimestamp();
    const batch = db.batch();
    batch.set(db.collection("employees").doc(uid), {
      uid, employeeId, organizationId: org, name, email: x.email, phone: "", role: x.role, department: x.department || "", designation: x.designation || "",
      active: true, invitedBy: x.invitedBy, inviteId: ref.id, createdBy: x.invitedBy, createdAt: now, updatedAt: now
    });
    batch.update(ref, { status: "accepted", acceptedAt: now, acceptedUid: uid, acceptLockUntil: null });
    await batch.commit();
    invalidateDirectory(org);
    await orgAudit(org, { uid, name, email: x.email, role: x.role }, "invitation.accept", { type: "user", id: uid, name }, { role: x.role, inviteId: ref.id, invitedBy: x.invitedBy });
    return { uid, organizationId: org, role: x.role as string, email: x.email as string };
  } catch (e) {
    if (created) await adminAuth.deleteUser(created.uid).catch(err => console.error("invite rollback failed", err));
    await ref.update({ acceptLockUntil: null }).catch(() => {});
    throw e;
  } finally { await releaseSeat(org, seat); }
}

// ---------- teams ----------

export type Team = { id: string; name: string; description: string; department: string; leadUids: string[]; memberUids: string[]; createdAt: number | null; updatedAt: number | null };
const toTeam = (id: string, x: FirebaseFirestore.DocumentData): Team => ({
  id, name: x.name || "", description: x.description || "", department: x.department || "",
  leadUids: Array.isArray(x.leadUids) ? x.leadUids : [], memberUids: Array.isArray(x.memberUids) ? x.memberUids : [],
  createdAt: toMs(x.createdAt), updatedAt: toMs(x.updatedAt)
});

export async function listTeams(org: string) {
  const snap = await teamsCol(org).get();
  return snap.docs.map(d => toTeam(d.id, d.data())).sort((a, b) => a.name.localeCompare(b.name));
}
export async function teamsLedBy(org: string, uid: string) {
  const snap = await teamsCol(org).where("leadUids", "array-contains", uid).get();
  return snap.docs.map(d => toTeam(d.id, d.data()));
}

/** Every lead and member must be an active account of the same organization; leads must be managers or tech. */
export async function validateTeamPeople(org: string, leadUids: string[], memberUids: string[]) {
  const dir = new Map((await directory(org)).map(e => [e.uid, e]));
  for (const uid of [...leadUids, ...memberUids]) if (!dir.get(uid)?.active) throw new Error("BAD_REQUEST: Everyone in a team must be an active member of your organization");
  for (const uid of leadUids) if (!(TEAM_LEAD_ROLES as string[]).includes(dir.get(uid)!.role)) throw new Error("BAD_REQUEST: Team leads must have the Manager or Tech role");
}
