import "server-only";
import { db } from "@/lib/firebase/admin";

/** organizations/{organizationId}: the tenant's profile record (ID immutable, name editable). */
export const orgRef = (org: string) => db.collection("organizations").doc(org);

const cache = new Map<string, { at: number; suspended: boolean }>();

/**
 * Refuses every request of a suspended organization (set by a platform admin). Organizations that predate signup
 * and have no organizations/{id} document yet are treated as active. Cached 30 s per server instance.
 */
export async function assertOrganizationActive(org: string) {
  const hit = cache.get(org);
  let suspended = hit && Date.now() - hit.at < 30_000 ? hit.suspended : null;
  if (suspended === null) {
    suspended = (await orgRef(org).get()).data()?.status === "suspended";
    cache.set(org, { at: Date.now(), suspended });
  }
  if (suspended) throw new Error("ORGANIZATION_SUSPENDED");
}
export const invalidateOrganizationStatus = (org: string) => cache.delete(org);
