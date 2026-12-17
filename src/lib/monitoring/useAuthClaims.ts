"use client";
import { useEffect, useState } from "react";
import { onAuthStateChanged, User } from "firebase/auth";
import { auth } from "@/lib/firebase/client";

/** verifyEmail: set for self-registered organization owners, who must confirm their email before using the app. */
/** platformAdmin: SaaS operator (Master Admin panel at /master); needn't belong to an organization. */
export type Claims = { role: string; organizationId: string; verifyEmail: boolean; platformAdmin: boolean };
export const isAdminRole = (role?: string) => role === "super_admin" || role === "admin" || role === "hr";

/** Current Firebase user plus their role/organization claims (token refreshed so new roles apply at once). */
export function useAuthClaims() {
  const [user, setUser] = useState<User | null>(null);
  const [claims, setClaims] = useState<Claims | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => onAuthStateChanged(auth, async u => {
    setUser(u); setClaims(null);
    if (u) {
      const t = await u.getIdTokenResult(true).catch(() => null);
      setClaims({ role: String(t?.claims.role || "employee"), organizationId: String(t?.claims.organizationId || ""), verifyEmail: t?.claims.verifyEmail === true, platformAdmin: t?.claims.platformAdmin === true });
    }
    setReady(true);
  }), []);
  return { user, claims, ready };
}
