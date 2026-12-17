// Pure rules for deleting notifications after they have been read. No Firebase imports, so it is unit-testable.

/** A notification is deleted this long after it is first read. */
export const READ_TTL_MS = 24 * 60 * 60 * 1000;
/** How long a deleted notification's id is remembered, so idempotent syncs don't raise it again. */
export const TOMBSTONE_TTL_MS = 90 * 24 * 60 * 60 * 1000;
/** Generated reminders (task assigned, leave decided) are only raised for items newer than this. */
export const REMINDER_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

type Stored = { read?: unknown; readAt?: unknown; readBy?: unknown; audience?: unknown; expireAt?: unknown };

const ms = (v: unknown): number | null => {
  if (v == null) return null;
  if (typeof v === "number") return v;
  if (v instanceof Date) return v.getTime();
  if (typeof v === "object" && typeof (v as { toMillis?: unknown }).toMillis === "function") return (v as { toMillis: () => number }).toMillis();
  return null;
};

/** Has anyone read it? Employee notifications use `read`; admin ones are read when any admin is in `readBy`. */
export function isRead(n: Stored): boolean {
  return n.audience === "admins" ? Array.isArray(n.readBy) && n.readBy.length > 0 : n.read === true;
}

export const expiryFrom = (readAtMs: number) => new Date(readAtMs + READ_TTL_MS);

/** Past its deletion time (and so hidden and deleted). Unread notifications never expire. */
export function isExpired(n: Stored, now: number): boolean {
  const e = ms(n.expireAt);
  return e !== null && e <= now && isRead(n);
}

/**
 * Read notifications stored before this rule existed have no `expireAt`. Returns the deletion time to backfill:
 * 24 h after `readAt` when known, otherwise 24 h from now. Null when nothing needs to change.
 */
export function backfillExpiry(n: Stored, now: number): Date | null {
  if (!isRead(n) || ms(n.expireAt) !== null) return null;
  return expiryFrom(ms(n.readAt) ?? now);
}
