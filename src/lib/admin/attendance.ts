import "server-only";
import { FieldValue, type Transaction } from "firebase-admin/firestore";
import { db } from "@/lib/firebase/admin";
import { orgTimeToUtc, summaryId } from "@/lib/monitoring/summary";
import { type Settings, earlyMinutes, hhmmToMin, lateMinutes } from "@/lib/employee/policy";
import type { UserContext } from "@/lib/monitoring/auth";

export type AttendanceChange = { checkIn?: string | null; checkOut?: string | null; markAs?: "present" | "half_day" | "absent" | null };

/**
 * Writes an HR/admin change to attendance/{org_emp_date}: times (org timezone) with late/early recomputed using the
 * employee's shift, an optional status override, and an entry in the doc's edit history. Use inside a transaction
 * after all reads.
 */
export function applyAttendanceChange(tx: Transaction, org: string, employeeId: string, date: string, change: AttendanceChange, settings: Settings, actor: UserContext, note: string) {
  const ref = db.collection("attendance").doc(summaryId(org, employeeId, date));
  const patch: Record<string, unknown> = { organizationId: org, employeeId, date, editedBy: actor.uid, editedAt: FieldValue.serverTimestamp(), editNote: note, updatedAt: FieldValue.serverTimestamp() };
  if (change.checkIn !== undefined) {
    patch.checkInAt = change.checkIn ? new Date(orgTimeToUtc(date, hhmmToMin(change.checkIn))) : null;
    patch.lateMinutes = change.checkIn ? lateMinutes(hhmmToMin(change.checkIn), settings) : 0;
  }
  if (change.checkOut !== undefined) {
    patch.checkOutAt = change.checkOut ? new Date(orgTimeToUtc(date, hhmmToMin(change.checkOut))) : null;
    patch.earlyMinutes = change.checkOut ? earlyMinutes(hhmmToMin(change.checkOut), settings) : 0;
    patch.loggedOut = !!change.checkOut;
  }
  if (change.markAs !== undefined) patch.statusOverride = change.markAs;
  patch.editHistory = FieldValue.arrayUnion({ at: Date.now(), by: actor.uid, byName: actor.name || actor.email || actor.uid, note, ...JSON.parse(JSON.stringify(change)) });
  tx.set(ref, patch, { merge: true });
  return ref;
}
