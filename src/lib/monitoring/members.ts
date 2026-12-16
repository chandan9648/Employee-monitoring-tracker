import "server-only";
import type { UserRecord } from "firebase-admin/auth";
import { Timestamp } from "firebase-admin/firestore";
import { adminAuth, db } from "@/lib/firebase/admin";
import { summaryId } from "@/lib/monitoring/summary";

export const toMs = (v: unknown) => (v instanceof Timestamp ? v.toMillis() : v instanceof Date ? v.getTime() : null);
export const num = (v: unknown) => (typeof v === "number" ? v : 0);
export const isAdminRole = (role: string) => role === "super_admin" || role === "admin" || role === "hr";
export const employeeIdOf = (u: UserRecord) => String(u.customClaims?.employeeId || u.uid);

export type Member = {
  uid: string; employeeId: string; email: string; name: string; department: string; designation: string; phone: string;
  role: string; disabled: boolean; createdAt: string; lastSignInAt: string | null;
};

/** Every Firebase Auth user whose custom claims place them in the organization, merged with their profile doc. */
export async function listOrgMembers(organizationId: string): Promise<Member[]> {
  const users: UserRecord[] = [];
  let pageToken: string | undefined;
  do {
    const page = await adminAuth.listUsers(1000, pageToken);
    for (const u of page.users) if (u.customClaims?.organizationId === organizationId) users.push(u);
    pageToken = page.pageToken;
  } while (pageToken);
  const profiles = new Map<string, FirebaseFirestore.DocumentData>();
  if (users.length) for (const d of await db.getAll(...users.map(u => db.collection("employees").doc(u.uid)))) if (d.exists) profiles.set(d.id, d.data()!);
  return users.map(u => toMember(u, profiles.get(u.uid))).sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email));
}

export function toMember(u: UserRecord, p: FirebaseFirestore.DocumentData = {}): Member {
  return {
    uid: u.uid, employeeId: employeeIdOf(u), email: u.email || "", name: p.name || u.displayName || "",
    department: p.department || "", designation: p.designation || "", phone: p.phone || "",
    role: String(u.customClaims?.role || "employee"), disabled: u.disabled,
    createdAt: u.metadata.creationTime, lastSignInAt: u.metadata.lastSignInTime || null
  };
}

export type DaySummary = {
  activeSeconds: number; idleSeconds: number; breakSeconds: number; hiddenSeconds: number;
  clicks: number; keyboardInteractions: number; scrollEvents: number; breaks: number;
  firstActivityAt: number | null; lastActivityAt: number | null;
};
export const emptyDay = (): DaySummary => ({ activeSeconds: 0, idleSeconds: 0, breakSeconds: 0, hiddenSeconds: 0, clicks: 0, keyboardInteractions: 0, scrollEvents: 0, breaks: 0, firstActivityAt: null, lastActivityAt: null });

export function toDay(s?: FirebaseFirestore.DocumentData): DaySummary {
  if (!s) return emptyDay();
  return {
    activeSeconds: num(s.activeSeconds), idleSeconds: num(s.idleSeconds), breakSeconds: num(s.breakSeconds), hiddenSeconds: num(s.hiddenSeconds),
    clicks: num(s.leftClicks) + num(s.rightClicks) + num(s.doubleClicks), keyboardInteractions: num(s.keyboardInteractions),
    scrollEvents: num(s.scrollEvents), breaks: num(s.breaks), firstActivityAt: toMs(s.firstActivityAt), lastActivityAt: toMs(s.lastActivityAt)
  };
}

/** One summary per member for a date (one document read each). Keyed by employeeId. */
export async function daySummaries(organizationId: string, employeeIds: string[], date: string) {
  const out = new Map<string, DaySummary>();
  if (!employeeIds.length) return out;
  const docs = await db.getAll(...employeeIds.map(id => db.collection("activity_summaries").doc(summaryId(organizationId, id, date))));
  docs.forEach((d, i) => out.set(employeeIds[i], toDay(d.exists ? d.data() : undefined)));
  return out;
}
