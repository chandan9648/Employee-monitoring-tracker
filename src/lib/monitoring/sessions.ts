import "server-only";
import { FieldValue, type Transaction } from "firebase-admin/firestore";
import { db } from "@/lib/firebase/admin";
import type { UserContext } from "@/lib/monitoring/auth";
import { toMs } from "@/lib/monitoring/members";
import { orgDateParts, summaryId } from "@/lib/monitoring/summary";
import { earlyMinutes, type Settings } from "@/lib/employee/policy";

export const OPEN_STATUSES = ["active", "idle", "disconnected", "on_break"];
/** A page reload within this window continues the same session instead of starting a new one. */
export const RESUME_MS = 5 * 60_000;

export const sessionRef = (id: string) => db.collection("employee_sessions").doc(id);
export const attendanceRef = (user: UserContext, date: string) => db.collection("attendance").doc(summaryId(user.organizationId, user.employeeId, date));

/** Loads a session and checks it belongs to the caller. Returns null when it doesn't. */
export async function ownSession(user: UserContext, id: string, tx?: Transaction) {
  const snap = tx ? await tx.get(sessionRef(id)) : await sessionRef(id).get();
  const s = snap.data();
  if (!snap.exists || !s || s.employeeId !== user.employeeId || s.organizationId !== user.organizationId) return null;
  return { snap, data: s };
}

export function publicSession(id: string, s: FirebaseFirestore.DocumentData) {
  return {
    id, status: s.status, loginAt: toMs(s.loginAt), lastHeartbeatAt: toMs(s.lastHeartbeatAt),
    breakStartedAt: toMs(s.breakStartedAt), breakType: s.currentBreakType || null, totalActiveSeconds: s.totalActiveSeconds || 0,
    totalIdleSeconds: s.totalIdleSeconds || 0, totalBreakSeconds: s.totalBreakSeconds || 0, device: s.device || null
  };
}

/**
 * Closes an open break inside a transaction: records its duration on the break doc, the session and
 * the day's summary (total, per type and a log entry). Callers must do all their reads first.
 */
export function closeBreak(tx: Transaction, user: UserContext, id: string, s: FirebaseFirestore.DocumentData, now: Date) {
  const started = toMs(s.breakStartedAt);
  if (s.status !== "on_break" || !started) return 0;
  const seconds = Math.max(0, Math.round((now.getTime() - started) / 1000));
  const type = String(s.currentBreakType || "personal");
  if (s.currentBreakId) tx.update(db.collection("employee_breaks").doc(s.currentBreakId), { endAt: now, durationSeconds: seconds });
  tx.update(sessionRef(id), {
    totalBreakSeconds: FieldValue.increment(seconds), currentBreakId: null, currentBreakType: null, breakStartedAt: null, updatedAt: FieldValue.serverTimestamp()
  });
  const { date } = orgDateParts(new Date(started));
  tx.set(db.collection("activity_summaries").doc(summaryId(user.organizationId, user.employeeId, date)), {
    organizationId: user.organizationId, employeeId: user.employeeId, date,
    breakSeconds: FieldValue.increment(seconds), breaks: FieldValue.increment(1),
    breakByType: { [type]: FieldValue.increment(seconds) },
    breakLog: FieldValue.arrayUnion({ id: s.currentBreakId || `${id}_${started}`, type, startAt: started, endAt: now.getTime(), seconds }),
    updatedAt: FieldValue.serverTimestamp()
  }, { merge: true });
  return seconds;
}

/** Records check-out on the day's attendance (the last sign-out of the day wins) and whether it was early. */
export function recordCheckOut(tx: Transaction, user: UserContext, at: Date, settings: Settings) {
  const p = orgDateParts(at);
  tx.set(attendanceRef(user, p.date), {
    organizationId: user.organizationId, employeeId: user.employeeId, date: p.date,
    checkOutAt: at, loggedOut: true, earlyMinutes: earlyMinutes(p.minuteOfDay, settings), updatedAt: FieldValue.serverTimestamp()
  }, { merge: true });
}
