// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { READ_TTL_MS, backfillExpiry, expiryFrom, isExpired, isRead } from "./retention-core.ts";

const NOW = Date.UTC(2026, 11, 17, 12);
const H = 3_600_000;

test("read state: employee uses read, admin uses readBy", () => {
  assert.equal(isRead({ read: true }), true);
  assert.equal(isRead({ read: false }), false);
  assert.equal(isRead({ audience: "admins", readBy: [] }), false);
  assert.equal(isRead({ audience: "admins", readBy: ["u1"] }), true);
  assert.equal(isRead({ audience: "admins", read: true }), false); // admin docs ignore `read`
});

test("expires 24 hours after being read, never while unread", () => {
  assert.equal(expiryFrom(NOW).getTime(), NOW + READ_TTL_MS);
  assert.equal(isExpired({ read: true, expireAt: new Date(NOW - 1) }, NOW), true);
  assert.equal(isExpired({ read: true, expireAt: new Date(NOW + H) }, NOW), false);
  assert.equal(isExpired({ read: true, expireAt: { toMillis: () => NOW } }, NOW), true); // Firestore Timestamp
  assert.equal(isExpired({ read: false, expireAt: new Date(NOW - H) }, NOW), false); // marked unread again
  assert.equal(isExpired({ read: true }, NOW), false);
});

test("backfills old read notifications from readAt, else from now", () => {
  assert.equal(backfillExpiry({ read: true, readAt: new Date(NOW - 30 * H) }, NOW)?.getTime(), NOW - 6 * H);
  assert.equal(backfillExpiry({ read: true }, NOW)?.getTime(), NOW + READ_TTL_MS);
  assert.equal(backfillExpiry({ audience: "admins", readBy: ["u1"] }, NOW)?.getTime(), NOW + READ_TTL_MS);
  assert.equal(backfillExpiry({ read: false }, NOW), null);
  assert.equal(backfillExpiry({ read: true, expireAt: new Date(NOW) }, NOW), null);
});
