import "server-only";
import { tombstonedIds } from "@/lib/notifications/retention";
import { NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { db } from "@/lib/firebase/admin";
import { requireUser, type UserContext } from "@/lib/monitoring/auth";
import { LIMITS, rateLimit, rateLimitUser } from "@/lib/monitoring/rate-limit";
import { listOrgMembers, toMs } from "@/lib/monitoring/members";
import { type Permission, isAdminAreaRole, resolvePermissions } from "@/lib/admin/permissions";
import { DEFAULT_GEOFENCE, type Geofence, toGeofence } from "@/lib/geo";
import { assertSubscriptionAccess } from "@/lib/billing/state";

// ---------- company settings ----------
export type NotificationPrefs = Record<AdminAlert, boolean>;
export type AdminAlert = "login" | "logout" | "late" | "absent" | "idle" | "breakExceeded" | "disconnected" | "overdueTask" | "leaveRequest" | "correctionRequest" | "security" | "billing";
export const ADMIN_ALERTS: Record<AdminAlert, string> = {
  login: "Employee login", logout: "Employee logout", late: "Late arrival", absent: "Employee absence",
  idle: "Excessive idle time", breakExceeded: "Break duration exceeded", disconnected: "Disconnected / stale sessions",
  overdueTask: "Overdue tasks", leaveRequest: "New leave requests", correctionRequest: "Attendance correction requests", security: "Security events",
  billing: "Subscription & payments"
};
export type Location = { id: string; name: string; address: string };
export type Company = {
  company: { name: string; legalName: string; email: string; phone: string; website: string; address: string };
  locations: Location[];
  notificationPrefs: NotificationPrefs;
  retentionDays: number;
  transparencyPolicy: string;
  rolePermissions: Partial<Record<string, Permission[]>>;
  employeeSeq: number;
  directorySyncedAt: number | null;
  /** Office GPS geofence checked before an employee can start a work session. */
  geofence: Geofence;
};
const DEFAULT_COMPANY: Company = {
  company: { name: "", legalName: "", email: "", phone: "", website: "", address: "" },
  locations: [],
  notificationPrefs: Object.fromEntries(Object.keys(ADMIN_ALERTS).map(k => [k, true])) as NotificationPrefs,
  retentionDays: 180,
  transparencyPolicy: "",
  rolePermissions: {},
  employeeSeq: 0,
  directorySyncedAt: null,
  geofence: DEFAULT_GEOFENCE
};
export const companyRef = (org: string) => db.collection("company_settings").doc(org);
const companyCache = new Map<string, { at: number; value: Company }>();
export async function getCompany(org: string): Promise<Company> {
  const hit = companyCache.get(org);
  if (hit && Date.now() - hit.at < 30_000) return hit.value;
  const raw = (await companyRef(org).get()).data() || {};
  const value: Company = {
    company: { ...DEFAULT_COMPANY.company, ...(raw.company || {}) },
    locations: Array.isArray(raw.locations) ? raw.locations : [],
    notificationPrefs: { ...DEFAULT_COMPANY.notificationPrefs, ...(raw.notificationPrefs || {}) },
    retentionDays: typeof raw.retentionDays === "number" ? raw.retentionDays : DEFAULT_COMPANY.retentionDays,
    transparencyPolicy: typeof raw.transparencyPolicy === "string" ? raw.transparencyPolicy : "",
    rolePermissions: raw.rolePermissions || {},
    employeeSeq: typeof raw.employeeSeq === "number" ? raw.employeeSeq : 0,
    directorySyncedAt: toMs(raw.directorySyncedAt),
    geofence: toGeofence(raw.geofence)
  };
  companyCache.set(org, { at: Date.now(), value });
  return value;
}
export const invalidateCompany = (org: string) => companyCache.delete(org);

// ---------- authorization ----------
export type AdminContext = { user: UserContext; perms: Permission[]; company: Company };

/**
 * Verifies the token, requires an admin-area role (super_admin / admin / hr) and, when given, at least one
 * of the permissions. Permissions are resolved server-side from the role and the organization's matrix —
 * never from anything the client sends.
 * Paid features also need an active subscription (SUBSCRIPTION_REQUIRED, HTTP 402). Billing, payment recovery and
 * account-management routes pass `billingExempt` so a lapsed company is never locked out of them.
 */
export async function requireAdminPerm(request: NextRequest, need?: Permission | Permission[], opts: { limit?: number; bucket?: "export" | "sensitive" | "billing"; billingExempt?: boolean } = {}): Promise<AdminContext> {
  const user = await requireUser(request);
  if (!isAdminAreaRole(user.role)) throw new Error("FORBIDDEN");
  rateLimit(`admin:${user.uid}`, opts.limit ?? LIMITS.admin);
  if (opts.bucket) rateLimitUser(user.uid, opts.bucket);
  const company = await getCompany(user.organizationId);
  const perms = resolvePermissions(user.role, company.rolePermissions);
  const needed = need ? (Array.isArray(need) ? need : [need]) : [];
  if (needed.length && !needed.some(p => perms.includes(p))) throw new Error("FORBIDDEN");
  if (!opts.billingExempt) await assertSubscriptionAccess(user.organizationId);
  return { user, perms, company };
}
export const has = (ctx: AdminContext, p: Permission) => ctx.perms.includes(p);
export function must(ctx: AdminContext, p: Permission) { if (!ctx.perms.includes(p)) throw new Error("FORBIDDEN"); }

// ---------- audit ----------
export function clientIp(request: NextRequest) {
  return (request.headers.get("x-forwarded-for")?.split(",")[0] || request.headers.get("x-real-ip") || "").trim().slice(0, 64) || null;
}
export type AuditInput = { targetUid?: string | null; targetEmployeeId?: string | null; targetName?: string | null; result?: "success" | "failure" | "denied"; details?: Record<string, unknown> };
/** Appends an audit entry. audit_logs are write-only for the app (no update/delete API; client rules deny all). */
export async function adminAudit(request: NextRequest, user: UserContext, action: string, input: AuditInput = {}) {
  await db.collection("audit_logs").add({
    organizationId: user.organizationId, actorUid: user.uid, actorName: user.name || user.email || user.uid, actorEmail: user.email || null, actorRole: user.role,
    action, category: action.split(".")[0], targetUid: input.targetUid || null, targetEmployeeId: input.targetEmployeeId || null, targetName: input.targetName || null,
    result: input.result || "success", details: input.details || {}, ip: clientIp(request), userAgent: (request.headers.get("user-agent") || "").slice(0, 200),
    at: FieldValue.serverTimestamp()
  }).catch(e => console.error("audit write failed", e));
}

// ---------- admin notifications ----------
// Stored in `notifications` with audience "admins" (employeeId null, so they never match an employee's queries).
// Read state is per admin (readBy). Keyed alerts use a deterministic id so they are created at most once.
export type AdminNotification = { type: AdminAlert; title: string; body: string; link?: string; employeeId?: string | null; employeeName?: string | null };
const adminNotifDoc = (org: string, n: AdminNotification) => ({
  organizationId: org, audience: "admins", employeeId: null, subjectEmployeeId: n.employeeId || null, subjectName: n.employeeName || null,
  type: n.type, title: n.title, body: n.body, link: n.link || null, readBy: [], createdAt: FieldValue.serverTimestamp()
});
const adminKeyRef = (org: string, key: string) => db.collection("notifications").doc(`adm_${org}_${key}`.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 300));

/** Raises admin alerts the organization has switched on. Never throws (alerts must not break the caller). */
export async function notifyAdmins(org: string, items: { n: AdminNotification; key?: string }[]) {
  try {
    if (!items.length) return;
    const prefs = (await getCompany(org)).notificationPrefs;
    const wanted = items.filter(i => prefs[i.n.type] !== false);
    if (!wanted.length) return;
    const keyed = wanted.filter(i => i.key);
    const keyRefs = keyed.map(i => adminKeyRef(org, i.key!));
    const [existing, deleted] = keyRefs.length ? await Promise.all([db.getAll(...keyRefs), tombstonedIds(keyRefs)]) : [[], new Set<string>()];
    const exists = new Set([...existing.filter(d => d.exists).map(d => d.id), ...deleted]); // deleted = read, then removed after 24 h
    const batch = db.batch();
    let writes = 0;
    for (const i of wanted) {
      if (i.key) { const ref = adminKeyRef(org, i.key); if (exists.has(ref.id)) continue; batch.create(ref, adminNotifDoc(org, i.n)); }
      else batch.create(db.collection("notifications").doc(), adminNotifDoc(org, i.n));
      writes++;
    }
    if (writes) await batch.commit().catch((e: { code?: number }) => { if (e.code !== 6) throw e; });
  } catch (e) { console.error("admin notification failed", e); }
}

// ---------- employee directory ----------
export type DirEmployee = {
  uid: string; employeeId: string; email: string; name: string; phone: string; department: string; designation: string;
  role: string; active: boolean; photo: string | null; joiningDate: string | null; reportingManagerUid: string | null; reportingManager: string | null;
  location: string | null; shiftId: string | null; leaveQuota: Record<string, number> | null; createdAt: number | null;
  /** Networks this account may be used from (empty = any). lastIp: the last public IP it used. */
  allowedIps: string[]; lastIp: string | null;
};
const dirCache = new Map<string, { at: number; value: DirEmployee[] }>();
export const invalidateDirectory = (org: string) => dirCache.delete(org);

function toDir(id: string, p: FirebaseFirestore.DocumentData): DirEmployee {
  const jd = typeof p.joiningDate === "string" ? p.joiningDate : toMs(p.joiningDate) ? new Date(toMs(p.joiningDate)!).toISOString().slice(0, 10) : null;
  return {
    uid: id, employeeId: String(p.employeeId || id), email: p.email || "", name: p.name || "", phone: p.phone || "",
    department: p.department || "", designation: p.designation || "", role: p.role || "employee", active: p.active !== false,
    photo: p.photo || null, joiningDate: jd, reportingManagerUid: p.reportingManagerUid || null, reportingManager: p.reportingManager || null,
    location: p.location || null, shiftId: p.shiftId || null, leaveQuota: p.leaveQuota || null, createdAt: toMs(p.createdAt),
    allowedIps: Array.isArray(p.allowedIps) ? p.allowedIps : [], lastIp: p.lastIp || null
  };
}

/**
 * Copies every Firebase Auth account of the organization into `employees` (role, email, name, enabled state),
 * so lists can be served from one indexed Firestore query instead of scanning all Auth users each time.
 */
export async function syncDirectory(org: string) {
  const members = await listOrgMembers(org);
  for (let i = 0; i < members.length; i += 400) {
    const batch = db.batch();
    for (const m of members.slice(i, i + 400)) {
      batch.set(db.collection("employees").doc(m.uid), {
        uid: m.uid, employeeId: m.employeeId, organizationId: org, email: m.email, role: m.role, active: !m.disabled,
        ...(m.name ? { name: m.name } : {}), ...(m.createdAt ? { authCreatedAt: new Date(m.createdAt) } : {})
      }, { merge: true });
    }
    await batch.commit();
  }
  await companyRef(org).set({ directorySyncedAt: FieldValue.serverTimestamp() }, { merge: true });
  invalidateCompany(org); invalidateDirectory(org);
  return members.length;
}

/** All (non-deleted) accounts of the organization from `employees`. Cached 15s per organization. */
export async function directory(org: string): Promise<DirEmployee[]> {
  const hit = dirCache.get(org);
  if (hit && Date.now() - hit.at < 15_000) return hit.value;
  if (!(await getCompany(org)).directorySyncedAt) await syncDirectory(org);
  const snap = await db.collection("employees").where("organizationId", "==", org).get();
  const value = snap.docs.filter(d => !d.data().deleted).map(d => toDir(d.id, d.data())).sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email));
  dirCache.set(org, { at: Date.now(), value });
  return value;
}

/** Staff = people who are monitored (employees and managers). Admin-area accounts are never counted. */
export const isStaff = (e: DirEmployee) => !isAdminAreaRole(e.role);
export async function activeStaff(org: string) { return (await directory(org)).filter(e => isStaff(e) && e.active); }

/** Optional filters shared by list/report endpoints. */
export function filterStaff(list: DirEmployee[], params: URLSearchParams) {
  const dep = params.get("department"), emp = params.get("employeeId"), loc = params.get("location");
  return list.filter(e => (!dep || e.department === dep) && (!emp || e.employeeId === emp || e.uid === emp) && (!loc || e.location === loc));
}
