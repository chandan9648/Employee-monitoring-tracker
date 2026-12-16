import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluatePosition, geofenceActive, haversineMeters, toGeofence } from "./geo.ts";

const office = { enabled: true, latitude: 28.6139, longitude: 77.209, radiusMeters: 100, maxAccuracyMeters: 50 };

test("haversine distance matches known values", () => {
  assert.equal(haversineMeters(10, 20, 10, 20), 0);
  // One degree of latitude ≈ 111.2 km.
  assert.ok(Math.abs(haversineMeters(0, 0, 1, 0) - 111_195) < 50);
  // New Delhi → Mumbai ≈ 1,150 km.
  const d = haversineMeters(28.6139, 77.209, 19.076, 72.8777);
  assert.ok(d > 1_140_000 && d < 1_160_000, String(d));
});

test("verification decision: inside, outside, poor accuracy", () => {
  // ~55 m north of the office.
  assert.equal(evaluatePosition(office, { latitude: 28.6144, longitude: 77.209, accuracy: 20 }).status, "verified");
  // ~1.1 km away.
  const far = evaluatePosition(office, { latitude: 28.6239, longitude: 77.209, accuracy: 10 });
  assert.equal(far.status, "outside_radius");
  assert.ok(far.distanceMeters > 1000);
  // Accurate enough to be inside, but the fix itself is too vague.
  assert.equal(evaluatePosition(office, { latitude: 28.6139, longitude: 77.209, accuracy: 200 }).status, "low_accuracy");
});

test("geofence config is read defensively", () => {
  assert.equal(geofenceActive(toGeofence({ enabled: true })), false); // no coordinates → not enforced
  assert.equal(geofenceActive(toGeofence({ ...office, latitude: 123 })), false);
  assert.equal(geofenceActive(toGeofence(office)), true);
  assert.deepEqual(toGeofence(null).radiusMeters, 100);
  assert.throws(() => evaluatePosition(toGeofence({}), { latitude: 0, longitude: 0, accuracy: 1 }));
});
