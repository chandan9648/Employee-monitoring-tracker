"use client";
import { createContext, useContext, useEffect } from "react";
import { useRouter } from "next/navigation";
import type { User } from "firebase/auth";
import { Loading } from "@/components/ui/ui";
import { type Claims, isAdminRole, useAuthClaims } from "@/lib/monitoring/useAuthClaims";

type AuthCtx = { user: User; claims: Claims };
const Ctx = createContext<AuthCtx | null>(null);

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth must be used inside <AuthGate>");
  return v;
}

/** Where each role lands after sign-in. */
export const homeFor = (role?: string) => (isAdminRole(role) ? "/admin" : "/me");

/**
 * Renders children only for a signed-in user whose role is allowed; otherwise sends them to sign-in
 * or to their own home. Server APIs enforce the same rules; this only keeps the UI consistent.
 */
export function AuthGate({ area, children }: { area: "admin" | "staff"; children: React.ReactNode }) {
  const { user, claims, ready } = useAuthClaims();
  const router = useRouter();
  const allowed = !!claims?.organizationId && (area === "admin" ? isAdminRole(claims.role) : !isAdminRole(claims.role));
  useEffect(() => {
    if (!ready) return;
    if (!user) router.replace("/");
    else if (claims?.organizationId && !allowed) router.replace(homeFor(claims.role));
  }, [ready, user, claims, allowed, router]);

  if (!ready || !user) return <div className="min-h-screen"><Loading /></div>;
  if (!claims?.organizationId) return <div className="grid min-h-screen place-items-center p-6"><div className="card max-w-md p-6 text-sm">
    <p className="font-medium">Your account isn’t set up yet</p>
    <p className="mt-1 text-muted">It isn’t assigned to an organization. Ask your admin to add you, then sign in again.</p>
  </div></div>;
  if (!allowed) return <div className="min-h-screen"><Loading label="Redirecting…" /></div>;
  return <Ctx.Provider value={{ user, claims }}>{children}</Ctx.Provider>;
}
