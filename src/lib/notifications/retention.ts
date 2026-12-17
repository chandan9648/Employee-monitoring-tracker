import "server-only";
import { FieldValue, type DocumentReference, type DocumentSnapshot } from "firebase-admin/firestore";
import { db } from "@/lib/firebase/admin";
import { TOMBSTONE_TTL_MS, backfillExpiry, isExpired } from "./retention-core";

export { READ_TTL_MS, REMINDER_MAX_AGE_MS, expiryFrom, isExpired } from "./retention-core";

/**
 * Read notifications are deleted from Firestore 24 h after they are first read (field `expireAt`).
 * Deleting leaves a tombstone with the same id in `notification_tombstones`, because many notifications have a
 * deterministic id and are re-created by idempotent syncs if the id disappears. Both collections also carry
 * `expireAt`, so a Firestore TTL policy on that field can delete them without this code (see README).
 */
const tombstones = () => db.collection("notification_tombstones");
export const tombstoneRef = (id: string) => tombstones().doc(id);

/** Ids (of the given refs) whose notification was deleted after being read: never create these again. */
export async function tombstonedIds(refs: DocumentReference[]): Promise<Set<string>> {
  if (!refs.length) return new Set();
  const snaps = await db.getAll(...refs.map(r => tombstoneRef(r.id)));
  return new Set(snaps.filter(s => s.exists).map(s => s.id));
}

async function deleteWithTombstones(docs: DocumentSnapshot[], now: number) {
  const expireAt = new Date(now + TOMBSTONE_TTL_MS);
  for (let i = 0; i < docs.length; i += 200) {
    const b = db.batch();
    for (const d of docs.slice(i, i + 200)) {
      b.delete(d.ref);
      b.set(tombstoneRef(d.id), { organizationId: d.get("organizationId") ?? null, deletedAt: FieldValue.serverTimestamp(), expireAt });
    }
    await b.commit();
  }
}

/**
 * Housekeeping for notifications a user has just loaded: deletes the expired ones, backfills `expireAt` on read
 * notifications stored before this rule existed, and returns only the ones still visible.
 */
export async function pruneLoaded<T extends DocumentSnapshot>(docs: T[], now = Date.now()): Promise<T[]> {
  const expired = docs.filter(d => isExpired(d.data() || {}, now));
  const backfill = docs.map(d => [d, backfillExpiry(d.data() || {}, now)] as const).filter(([, e]) => e);
  try {
    if (expired.length) await deleteWithTombstones(expired, now);
    for (let i = 0; i < backfill.length; i += 400) {
      const b = db.batch();
      backfill.slice(i, i + 400).forEach(([d, e]) => b.update(d.ref, { expireAt: e }));
      await b.commit();
    }
  } catch (e) { console.error("notification cleanup failed", e); }
  const gone = new Set(expired.map(d => d.id));
  return docs.filter(d => !gone.has(d.id));
}

/** Deletes every expired notification (all organizations) and every expired tombstone. For the scheduled job. */
export async function purgeExpiredNotifications(maxBatches = 50) {
  const now = Date.now();
  let notifications = 0, tombstonesRemoved = 0;
  for (let i = 0; i < maxBatches; i++) {
    const snap = await db.collection("notifications").where("expireAt", "<=", new Date(now)).limit(200).get();
    const docs = snap.docs.filter(d => isExpired(d.data(), now)); // skip any marked unread again
    if (docs.length) await deleteWithTombstones(docs, now);
    // Marked unread again after expiry: clear the stale expiry so the query doesn't keep returning it.
    const stale = snap.docs.filter(d => !isExpired(d.data(), now));
    if (stale.length) { const b = db.batch(); stale.forEach(d => b.update(d.ref, { expireAt: FieldValue.delete() })); await b.commit(); }
    notifications += docs.length;
    if (snap.size < 200) break;
  }
  for (let i = 0; i < maxBatches; i++) {
    const snap = await tombstones().where("expireAt", "<=", new Date(now)).limit(400).get();
    if (snap.empty) break;
    const b = db.batch(); snap.docs.forEach(d => b.delete(d.ref)); await b.commit();
    tombstonesRemoved += snap.size;
    if (snap.size < 400) break;
  }
  return { notifications, tombstones: tombstonesRemoved };
}
