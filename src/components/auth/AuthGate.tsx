"use client";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { sendEmailVerification, signOut } from "firebase/auth";
import { auth } from "@/lib/firebase/client";
import { useRouter } from "next/navigation";
import type { User } from "firebase/auth";
import { Loading } from "@/components/ui/ui";
import { ConfirmHost, confirmDialog } from "@/components/ui/feedback";
import { Icon } from "@/components/ui/Icon";
import { ApiError, IP_BLOCKED_EVENT, monitoringFetch } from "@/lib/monitoring/client";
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
/** Landing page after sign-in: Master Admins go to /master, everyone else to their role's home. */
export const landingFor = (claims: Claims | null) => (claims?.platformAdmin ? "/master" : homeFor(claims?.role));
/** Signed in with enough claims to open some area of the app. */
export const hasHome = (claims: Claims | null) => !!(claims?.organizationId || claims?.platformAdmin);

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
    if (!user) router.replace("/login");
    else if (!claims?.organizationId && claims?.platformAdmin) router.replace("/master");
    else if (claims?.organizationId && !allowed) router.replace(homeFor(claims.role));
  }, [ready, user, claims, allowed, router]);

  if (!ready || !user) return <div className="min-h-screen"><Loading /></div>;
  if (!claims?.organizationId && claims?.platformAdmin) return <div className="min-h-screen"><Loading label="Opening Master Admin…" /></div>;
  if (!claims?.organizationId) return <div className="grid min-h-screen place-items-center p-6"><div className="card max-w-md p-6 text-sm">
    <p className="font-medium">Your account isn’t set up yet</p>
    <p className="mt-1 text-muted">It isn’t assigned to an organization. Ask your admin to add you, then sign in again.</p>
  </div></div>;
  if (!allowed) return <div className="min-h-screen"><Loading label="Redirecting…" /></div>;
  if (claims.verifyEmail && !user.emailVerified) return <VerifyEmail user={user} />;
  return <NetworkCheck uid={user.uid}><Ctx.Provider value={{ user, claims }}>{children}</Ctx.Provider></NetworkCheck>;
}

type Blocked = { ip: string; message: string };

/**
 * Accounts a Super Admin locked to certain IP addresses: checks the network once when the app opens, and again
 * whenever any API call is refused with IP_NOT_ALLOWED (e.g. after switching from office Wi-Fi to mobile data).
 */
function NetworkCheck({ uid, children }: { uid: string; children: React.ReactNode }) {
  const [state, setState] = useState<"checking" | "ok" | Blocked>("checking");
  const check = useCallback(async () => {
    setState("checking");
    try { await monitoringFetch("/api/auth/check", undefined, "GET"); setState("ok"); }
    catch (e) { setState(e instanceof ApiError && e.code === "IP_NOT_ALLOWED" ? s => (typeof s === "object" ? s : { ip: "", message: e.message }) : "ok"); }
  }, []);
  useEffect(() => { void check(); }, [check, uid]);
  useEffect(() => {
    const on = (e: Event) => setState((e as CustomEvent<Blocked>).detail);
    window.addEventListener(IP_BLOCKED_EVENT, on);
    return () => window.removeEventListener(IP_BLOCKED_EVENT, on);
  }, []);
  if (state === "checking") return <div className="min-h-screen"><Loading label="Checking your network…" /></div>;
  if (state !== "ok") return <IpBlocked blocked={state} onRetry={() => void check()} />;
  return <>{children}</>;
}

function IpBlocked({ blocked, onRetry }: { blocked: Blocked; onRetry: () => void }) {
  async function leave() {
    if (!(await confirmDialog({ title: "Sign out?", body: "You can sign in again once you’re on an approved network.", confirmLabel: "Sign out", tone: "danger" }))) return;
    await signOut(auth).catch(() => {});
    window.location.assign("/login");
  }
  return <div className="grid min-h-screen place-items-center p-6"><div className="card max-w-md space-y-4 p-6 text-sm">
    <span className="grid h-12 w-12 place-items-center rounded-2xl bg-rose-500/10 text-rose-600 dark:text-rose-300"><Icon name="wifi_lock" size={26} /></span>
    <p className="text-lg font-semibold">This network isn’t approved</p>
    <p className="text-muted">Your account can only be used from the networks your admin approved (for example, the office Wi-Fi).</p>
    {blocked.ip && <p className="rounded-lg bg-surface-2 px-3 py-2">Your current IP address: <b className="font-mono text-fg">{blocked.ip}</b></p>}
    <p className="text-muted">Connect to an approved network and try again, or ask your admin to add this IP address to your account.</p>
    <div className="flex flex-wrap gap-2">
      <button className="btn btn-primary" onClick={onRetry}><Icon name="refresh" size={18} />Try again</button>
      <button className="btn btn-ghost" onClick={() => void leave()}>Sign out</button>
    </div>
    <ConfirmHost />
  </div></div>;
}

/** Organization owners confirm their email before the workspace opens (the API enforces the same rule). */
function VerifyEmail({ user }: { user: User }) {
  const [msg, setMsg] = useState(""); const [busy, setBusy] = useState(false);
  async function resend() {
    setBusy(true); setMsg("");
    try { await sendEmailVerification(user, { url: `${window.location.origin}/admin/onboarding` }); setMsg("Verification email sent. Check your inbox and spam folder."); }
    catch (e) { setMsg((e as { code?: string }).code?.includes("too-many-requests") ? "Please wait a minute before requesting another email." : "Couldn’t send the email. Try again shortly."); }
    finally { setBusy(false); }
  }
  async function leave() {
    if (!(await confirmDialog({ title: "Sign out?", body: "Your email is still unverified. You can sign in again later and finish verification.", confirmLabel: "Sign out", tone: "danger" }))) return;
    await signOut(auth).catch(() => {});
    window.location.assign("/login");
  }
  async function check() {
    setBusy(true); setMsg("");
    await user.reload().catch(() => {});
    if (auth.currentUser?.emailVerified) { await auth.currentUser.getIdToken(true); window.location.reload(); }
    else { setMsg("Not verified yet. Open the link in the email we sent, then try again."); setBusy(false); }
  }
  return <div className="grid min-h-screen place-items-center p-6"><div className="card max-w-md space-y-4 p-6 text-sm">
    <p className="text-lg font-semibold">Verify your email</p>
    <p className="text-muted">We sent a verification link to <b className="text-fg">{user.email}</b>. Open it to activate your organization’s workspace.</p>
    {msg && <p className="rounded-lg bg-surface-2 px-3 py-2">{msg}</p>}
    <div className="flex flex-wrap gap-2">
      <button className="btn btn-primary" disabled={busy} onClick={() => void check()}>I’ve verified my email</button>
      <button className="btn btn-outline" disabled={busy} onClick={() => void resend()}>Resend email</button>
      <button className="btn btn-ghost" onClick={() => void leave()}>Sign out</button>
    </div>
    <ConfirmHost />
  </div></div>;
}
