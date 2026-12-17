"use client";
import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { signOut } from "firebase/auth";
import { auth } from "@/lib/firebase/client";
import { Icon } from "@/components/ui/Icon";
import { Avatar, Pill, ThemeToggle, roleTone } from "@/components/ui/ui";
import { useAuth } from "@/components/auth/AuthGate";
import { endSession } from "@/lib/monitoring/tracker-store";
import { ConfirmHost, confirmDialog } from "@/components/ui/feedback";

/** `roles`: shown only to these roles (the API enforces the same rule). */
export type NavItem = { href: string; label: string; icon: string; exact?: boolean; roles?: string[] };

export const STAFF_NAV: NavItem[] = [
  { href: "/me", label: "Dashboard", icon: "space_dashboard", exact: true },
  { href: "/me/attendance", label: "My Attendance", icon: "event_available" },
  { href: "/me/activity", label: "My Activity", icon: "monitoring" },
  { href: "/me/hours", label: "Working Hours", icon: "schedule" },
  { href: "/me/breaks", label: "Break Management", icon: "coffee" },
  { href: "/me/tasks", label: "My Tasks", icon: "task_alt" },
  { href: "/me/team", label: "My Team", icon: "groups", roles: ["manager", "tech"] },
  { href: "/me/leave", label: "Leave Management", icon: "beach_access" },
  { href: "/me/performance", label: "My Performance", icon: "trending_up" },
  { href: "/me/notifications", label: "Notifications", icon: "notifications" },
  { href: "/me/profile", label: "My Profile", icon: "account_circle" },
  { href: "/me/support", label: "Help & Support", icon: "support_agent" }
];

export function Brand({ compact = false }: { compact?: boolean }) {
  return <Link href="/" className="flex items-center gap-2.5">
    <span className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-xl bg-white p-0.5 shadow-sm ring-1 ring-line"><Image src="/logo-mark.png" alt="" width={64} height={64} className="h-full w-full object-contain" priority /></span>
    <span className={`min-w-0 leading-tight ${compact ? "hidden sm:block" : ""}`}><span className="block truncate text-[15px] font-semibold">Work Pulse Analyzer</span><span className="block text-[11px] text-subtle">Employee monitoring</span></span>
  </Link>;
}

export function AppShell({ nav, topbarExtra, children, variant = "admin", badges = {}, photo }:
  { nav: NavItem[]; topbarExtra?: React.ReactNode; children: React.ReactNode; variant?: "admin" | "employee"; badges?: Record<string, number>; photo?: string | null }) {
  const employee = variant === "employee";
  const { user, claims } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenu(false); };
    document.addEventListener("mousedown", close); return () => document.removeEventListener("mousedown", close);
  }, []);

  const name = user.displayName || user.email || "";
  const [signingOut, setSigningOut] = useState(false);
  async function logout() {
    setMenu(false);
    const ok = await confirmDialog({
      title: "Sign out?",
      body: employee ? "Your work session will end and your check-out time will be recorded now." : "You’ll need to sign in again to use the dashboard.",
      confirmLabel: "Sign out",
      tone: "danger"
    });
    if (!ok) return;
    setSigningOut(true);
    try {
      await endSession(); // closes the monitoring session so logout time is exact
      await signOut(auth);
      router.replace("/login");
    } catch { setSigningOut(false); }
  }
  const isActive = (n: NavItem) => (n.exact ? pathname === n.href : pathname === n.href || pathname.startsWith(`${n.href}/`));

  const activeCls = employee ? "bg-accent-soft text-accent-fg" : "bg-brand-soft text-brand-fg";
  const sidebar = <nav className="flex h-full flex-col gap-1 overflow-y-auto p-4" aria-label="Main">
    <div className="mb-6 px-2 pt-1"><Brand /></div>
    <p className="px-3 pb-1 text-[11px] font-medium uppercase tracking-wider text-subtle">{employee ? "Employee panel" : "Menu"}</p>
    {nav.map(n => <Link key={n.href} href={n.href} aria-current={isActive(n) ? "page" : undefined}
      className={`relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition ${isActive(n) ? activeCls : "text-muted hover:bg-surface-2 hover:text-fg"}`}>
      {employee && isActive(n) && <span className="absolute inset-y-1.5 left-0 w-1 rounded-r bg-accent" />}
      <Icon name={n.icon} size={20} filled={isActive(n)} />{n.label}
      {!!badges[n.href] && <span className="ml-auto min-w-5 rounded-full bg-accent px-1.5 text-center text-[11px] font-semibold leading-5 text-white">{badges[n.href] > 99 ? "99+" : badges[n.href]}</span>}
    </Link>)}
    <div className="mt-auto rounded-xl border border-line bg-surface-2 p-3 text-xs text-muted [@media(max-height:820px)]:hidden">
      <div className="mb-1 flex items-center gap-1.5 font-medium text-fg"><Icon name="shield_lock" size={16} />Privacy first</div>
      Only activity counts are recorded — never keystrokes, screenshots or other websites.
    </div>
  </nav>;

  return <div className={`min-h-screen overflow-x-clip lg:pl-64 ${employee ? "employee-panel" : ""}`}>
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 border-r border-line bg-surface lg:block">{sidebar}</aside>
    {open && <div className="fixed inset-0 z-40 lg:hidden">
      <div className="absolute inset-0 bg-slate-950/50" onClick={() => setOpen(false)} />
      <aside className="absolute inset-y-0 left-0 w-72 max-w-[85vw] border-r border-line bg-surface">{sidebar}</aside>
    </div>}

    <header className="sticky top-0 z-20 flex h-16 items-center gap-2 border-b border-line bg-surface/80 px-2 backdrop-blur sm:gap-3 sm:px-4 lg:px-8">
      <button className="btn btn-ghost shrink-0 !p-2 lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu"><Icon name="menu" /></button>
      <div className="min-w-0 lg:hidden"><Brand compact /></div>
      <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-2">
        {topbarExtra}
        <ThemeToggle />
        <div className="relative" ref={menuRef}>
          <button onClick={() => setMenu(m => !m)} className="flex items-center gap-2 rounded-lg p-1 pr-2 hover:bg-surface-2" aria-haspopup="menu" aria-expanded={menu}>
            <Avatar name={name} size={32} src={photo} />
            <span className="hidden text-left leading-tight sm:block"><span className="block max-w-40 truncate text-sm font-medium">{user.displayName || user.email}</span><span className="block text-[11px] capitalize text-subtle">{claims.role}</span></span>
            <Icon name="expand_more" size={18} className="text-subtle" />
          </button>
          {menu && <div role="menu" className="card absolute right-0 mt-2 w-60 max-w-[calc(100vw-1rem)] overflow-hidden p-1">
            <div className="border-b border-line px-3 py-2.5"><p className="truncate text-sm font-medium">{user.email}</p><div className="mt-1"><Pill tone={roleTone(claims.role)}>{claims.role}</Pill></div></div>
            <Link href={nav.find(n => n.href.endsWith("/profile"))?.href || "/"} className="flex items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-surface-2" onClick={() => setMenu(false)}><Icon name="account_circle" size={18} />My profile</Link>
            <button onClick={() => void logout()} className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm text-rose-600 hover:bg-surface-2 dark:text-rose-400"><Icon name="logout" size={18} />Sign out</button>
          </div>}
        </div>
      </div>
    </header>
    <main className="mx-auto min-w-0 max-w-7xl space-y-6 p-3 sm:p-4 lg:p-8">{children}</main>
    <ConfirmHost />
    {signingOut && <div className="fixed inset-0 z-[80] grid place-items-center bg-slate-950/50 backdrop-blur-sm" role="status" aria-live="polite">
      <div className="card flex items-center gap-3 px-5 py-4"><Icon name="progress_activity" size={22} className="animate-spin text-brand-fg" />Signing out…</div>
    </div>}
  </div>;
}
