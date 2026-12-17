"use client";
import { useEffect } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { signOut } from "firebase/auth";
import { auth } from "@/lib/firebase/client";
import { useAuthClaims } from "@/lib/monitoring/useAuthClaims";
import { homeFor } from "@/components/auth/AuthGate";
import { Icon } from "@/components/ui/Icon";
import { Loading, ThemeToggle } from "@/components/ui/ui";
import { ConfirmHost, Toaster, confirmDialog } from "@/components/ui/feedback";

/**
 * Master Admin (SaaS operator) area. Only accounts with the `platformAdmin` claim may open it; every API it calls
 * checks the same claim on the server, so this gate only keeps the UI consistent.
 */
export default function MasterLayout({ children }: { children: React.ReactNode }) {
  const { user, claims, ready } = useAuthClaims();
  const router = useRouter();
  useEffect(() => {
    if (!ready) return;
    if (!user) router.replace("/login");
    else if (claims && !claims.platformAdmin) router.replace(claims.organizationId ? homeFor(claims.role) : "/login");
  }, [ready, user, claims, router]);
  async function logout() {
    if (!(await confirmDialog({ title: "Sign out of Master Admin?", body: "You’ll need to sign in again to manage companies and subscriptions.", confirmLabel: "Sign out", tone: "danger" }))) return;
    await signOut(auth).catch(() => {});
    window.location.assign("/login");
  }
  if (!ready || !user || !claims?.platformAdmin) return <div className="min-h-screen"><Loading /></div>;

  return <div className="min-h-screen bg-bg">
    <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-line bg-surface/85 px-3 backdrop-blur lg:px-6">
      <span className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-xl bg-white p-0.5 shadow-sm ring-1 ring-line"><Image src="/logo-mark.png" alt="" width={64} height={64} className="h-full w-full object-contain" priority /></span>
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold leading-tight">Work Pulse Analyzer</p>
        <p className="text-xs text-muted">Master Admin</p>
      </div>
      <div className="ml-auto flex items-center gap-2">
        {claims.organizationId && <Link href="/admin" className="btn btn-ghost btn-sm hidden sm:inline-flex"><Icon name="apartment" size={18} />My company</Link>}
        <span className="hidden max-w-56 truncate text-xs text-muted md:block">{user.email}</span>
        <ThemeToggle />
        <button className="btn btn-outline btn-sm" onClick={() => void logout()}><Icon name="logout" size={18} />Sign out</button>
      </div>
    </header>
    <main className="mx-auto max-w-7xl p-3 sm:p-4 lg:p-6">{children}</main>
    <Toaster /><ConfirmHost />
  </div>;
}
