// Office geofence maths. Pure (no Firebase) so the server and `node --test` share it.
// Browser GPS is an approximate signal: this checks a reported position, it cannot prove the device wasn't spoofed.

export type Geofence = {
  enabled: boolean;
  latitude: number | null;
  longitude: number | null;
  /** Allowed distance from the office, metres. */
  radiusMeters: number;
  /** Fixes less precise than this (accuracy radius, metres) are rejected; the employee is asked to retry. */
  maxAccuracyMeters: number;
};
export const DEFAULT_GEOFENCE: Geofence = { enabled: false, latitude: null, longitude: null, radiusMeters: 100, maxAccuracyMeters: 50 };

/** Minutes a successful verification stays valid for starting a session (single use). */
export const VERIFICATION_TTL_MINUTES = 10;

export type GeoStatus = "verified" | "outside_radius" | "low_accuracy";

const EARTH_RADIUS_M = 6_371_008.8; // mean Earth radius (IUGG)
const rad = (deg: number) => (deg * Math.PI) / 180;

/** Great-circle distance in metres between two WGS84 points (Haversine formula). */
export function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number) {
  const dLat = rad(lat2 - lat1), dLon = rad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)));
}

export const validLatitude = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= -90 && v <= 90;
export const validLongitude = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= -180 && v <= 180;

/** The geofence is only enforced when it is switched on and has a complete, valid office position. */
export const geofenceActive = (g: Geofence) => g.enabled && validLatitude(g.latitude) && validLongitude(g.longitude) && g.radiusMeters > 0;

/**
 * Decides a verification from a reported fix. Accuracy is checked first: a vague fix can't place anyone inside
 * or outside the radius, so the employee is asked to retry rather than being blocked.
 */
export function evaluatePosition(g: Geofence, pos: { latitude: number; longitude: number; accuracy: number }) {
  if (!geofenceActive(g)) throw new Error("Geofence is not configured");
  const distanceMeters = Math.round(haversineMeters(pos.latitude, pos.longitude, g.latitude!, g.longitude!));
  const accuracyMeters = Math.round(pos.accuracy);
  const status: GeoStatus = pos.accuracy > g.maxAccuracyMeters ? "low_accuracy" : distanceMeters <= g.radiusMeters ? "verified" : "outside_radius";
  return { status, distanceMeters, accuracyMeters, radiusMeters: g.radiusMeters, maxAccuracyMeters: g.maxAccuracyMeters };
}

/** Reads a stored geofence (company_settings.geofence) defensively; anything invalid falls back to defaults. */
export function toGeofence(raw: unknown): Geofence {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const num = (v: unknown, d: number, min: number, max: number) => (typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? v : d);
  return {
    enabled: r.enabled === true,
    latitude: validLatitude(r.latitude) ? r.latitude : null,
    longitude: validLongitude(r.longitude) ? r.longitude : null,
    radiusMeters: num(r.radiusMeters, DEFAULT_GEOFENCE.radiusMeters, 10, 50_000),
    maxAccuracyMeters: num(r.maxAccuracyMeters, DEFAULT_GEOFENCE.maxAccuracyMeters, 5, 5_000)
  };
}
