// Organization (tenant) rules that need no Firebase: signup validation, name normalization, ID generation,
// invitation tokens and tenant checks. Pure so `node --test` can run it (relative imports, no "server-only").
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { assignableRoles } from "../admin/permissions.ts";

export { COMPANY_SIZES, normalizeOrgName, passwordProblems, signupSchema, type SignupInput } from "./validation.ts";

// ---------- organization names & IDs ----------

/** Document ID for organization_registry: a hash, so the user-typed name is never used as an ID. */
export const registryKey = (normalized: string) => createHash("sha256").update(`org-name:${normalized}`).digest("hex").slice(0, 40);

const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";
/** Random, immutable organization ID (org_ + 20 chars, ~103 bits). Never derived from the company name. */
export function newOrganizationId() {
  const bytes = randomBytes(20);
  let id = "org_";
  for (const b of bytes) id += ALPHABET[b % ALPHABET.length];
  return id;
}
export const ORG_ID_RE = /^org_[a-z0-9]{3,40}$/;

// ---------- tenant checks ----------

/**
 * The organization a request may act on is always the caller's own (from the verified token). A request that names
 * another organization is refused outright rather than silently rewritten, so the attempt is visible.
 */
export function requireSameOrganization(user: { organizationId: string }, requestedOrganizationId?: string | null) {
  if (!user.organizationId) throw new Error("FORBIDDEN");
  if (requestedOrganizationId && requestedOrganizationId !== user.organizationId) throw new Error("FORBIDDEN");
  return user.organizationId;
}

/** A record read by ID belongs to the caller's organization (else it is reported as missing, so IDs can't be probed). */
export function assertOwnedRecord<T extends { organizationId?: unknown }>(user: { organizationId: string }, record: T | null | undefined): T {
  if (!record || record.organizationId !== user.organizationId) throw new Error("NOT_FOUND");
  return record;
}

// ---------- invitations ----------

export const INVITE_TTL_MS = 7 * 24 * 3600_000;
export const INVITE_ID_RE = /^[A-Za-z0-9]{20}$/;

export const hashInviteSecret = (secret: string) => createHash("sha256").update(`invite:${secret}`).digest("hex");

/**
 * Invitation link token: `<organizationId>.<inviteId>.<secret>`. Only the secret's hash is stored, so a database
 * reader can't accept invitations. The organization comes from the stored invitation, never from request input.
 */
export function mintInviteToken(organizationId: string, inviteId: string) {
  const secret = randomBytes(24).toString("base64url");
  return { token: `${organizationId}.${inviteId}.${secret}`, secretHash: hashInviteSecret(secret) };
}

export function parseInviteToken(token: string) {
  const parts = String(token || "").trim().split(".");
  if (parts.length !== 3) return null;
  const [organizationId, inviteId, secret] = parts;
  if (!ORG_ID_RE.test(organizationId) && !/^[A-Za-z0-9_-]{3,64}$/.test(organizationId)) return null;
  if (!INVITE_ID_RE.test(inviteId) || !/^[A-Za-z0-9_-]{20,64}$/.test(secret)) return null;
  return { organizationId, inviteId, secret };
}

export function inviteSecretMatches(secret: string, storedHash: string) {
  const a = Buffer.from(hashInviteSecret(secret), "hex"), b = Buffer.from(String(storedHash || ""), "hex");
  return a.length === b.length && a.length > 0 && timingSafeEqual(a, b);
}

export type InviteStatus = "pending" | "accepted" | "revoked" | "expired";
export function inviteState(invite: { status?: string; expiresAt?: number | null }, now = Date.now()): InviteStatus {
  if (invite.status === "accepted" || invite.status === "revoked") return invite.status;
  if (!invite.expiresAt || invite.expiresAt <= now) return "expired";
  return "pending";
}

/**
 * Who may invite whom: the same rule as creating accounts (only roles below your own; super_admin may add another
 * super_admin, which needs an explicit confirmation in the UI and is audited).
 */
export const canInviteRole = (actorRole: string, role: string) => (assignableRoles(actorRole) as string[]).includes(role);

// ---------- teams ----------

/** A team lead (manager/tech) sees only the teams they lead; members of other teams stay private. */
export function ledTeams<T extends { leadUids?: string[] }>(teams: T[], uid: string) {
  return teams.filter(t => Array.isArray(t.leadUids) && t.leadUids.includes(uid));
}
export function teamMemberUids(teams: { memberUids?: string[] }[]) {
  return [...new Set(teams.flatMap(t => (Array.isArray(t.memberUids) ? t.memberUids : [])))];
}

// ---------- custom claims ----------

/**
 * Claims of the person who registers an organization: its Super Admin, with email verification required.
 * This is the only place a super_admin claim is created without an existing Super Admin's action.
 */
export const ownerClaims = (organizationId: string) => ({ organizationId, role: "super_admin", employeeId: "EMP0001", verifyEmail: true });

/** Claims of someone accepting an invitation: organization and role come from the stored invitation only. */
export const inviteeClaims = (invite: { organizationId: string; role: string }, employeeId: string) => ({ organizationId: invite.organizationId, role: invite.role, employeeId });
