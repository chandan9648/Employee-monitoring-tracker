import "server-only";
import type { NextRequest } from "next/server";
import { type UserContext, requireUser } from "@/lib/monitoring/auth";
import { requireAdminPerm } from "@/lib/admin/server";
import { assertSubscriptionAccess } from "@/lib/billing/state";
import { assertOwnedRecord, requireSameOrganization } from "@/lib/organization/core";
import { organizationProfile } from "@/lib/organization/server";
import type { Permission, Role } from "@/lib/admin/permissions";

/*
 * The authorization vocabulary used across the API. Identity, organization and role always come from the verified
 * Firebase ID token's custom claims (set only by server code); nothing the browser sends is trusted for them.
 * All tenant data is read through the Admin SDK, which bypasses Firestore rules, so these checks ARE the isolation.
 */

/** Verifies the Bearer ID token (revocation checked), the organization's status and, for staff, the subscription. */
export const verifyFirebaseToken = (request: NextRequest): Promise<UserContext> => requireUser(request);

/** The caller's organization profile (organizations/{organizationId}), from their token — never from input. */
export async function getUserOrganization(user: UserContext) {
  return organizationProfile(user.organizationId);
}

/** Refuses a request that names any organization other than the caller's own. Returns the caller's organization ID. */
export function requireOrganizationAccess(user: UserContext, requestedOrganizationId?: string | null) {
  return requireSameOrganization(user, requestedOrganizationId);
}

/** Requires one of the given roles. */
export function requireRole(user: UserContext, roles: Role | Role[]) {
  const list = Array.isArray(roles) ? roles : [roles];
  if (!(list as string[]).includes(user.role)) throw new Error("FORBIDDEN");
  return user;
}

/** Paid features: throws SUBSCRIPTION_REQUIRED (HTTP 402) unless the organization's subscription allows access. */
export const requireActiveSubscription = (user: UserContext) => assertSubscriptionAccess(user.organizationId);

/** A record fetched by ID must belong to the caller's organization; otherwise it is reported as not found. */
export function verifyOrganizationOwnership<T extends { organizationId?: unknown }>(user: UserContext, record: T | null | undefined): T {
  return assertOwnedRecord(user, record);
}

/** Admin-area access with permission matrix (super_admin / admin / hr), for convenience in new routes. */
export const requirePermission = (request: NextRequest, perm: Permission | Permission[], opts?: Parameters<typeof requireAdminPerm>[2]) => requireAdminPerm(request, perm, opts);
