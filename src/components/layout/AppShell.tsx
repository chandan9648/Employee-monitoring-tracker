"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { signOut } from "firebase/auth";
import { auth } from "@/lib/firebase/client";
import { Icon } from "@/components/ui/Icon";
import { Avatar, Pill, ThemeToggle, roleTone } from "@/components/ui/ui";
import { useAuth } from "@/components/auth/AuthGate";
import { endSession } from "@/lib/monitoring/tracker-store";

export type NavItem = { href: string; label: string; icon: string; exact?: boolean };

export const ADMIN_NAV: NavItem[] = [
  { href: "/admin", label: "Overview", icon: "space_dashboard", exact: true },
  { href: "/admin/employees", label: "Employees", icon: "group" },
  { href: "/admin/attendance", label: "Attendance", icon: "event_available" },
  { href: "/admin/profile", label: "My profile", icon: "account_circle" }
];
export const STAFF_NAV: NavItem[] = [
  { href: "/me", label: "Dashboard", icon: "space_dashboard", exact: true },
  { href: "/me/history", label: "My activity", icon: "insights" },
  { href: "/me/profile", label: "My profile", icon: "account_circle" }
];

export function Brand() {
  return <Link href="/" className="flex items-center gap-2.5">
    <span className="grid h-9 w-9 place-items-center rounded-xl bg-brand text-white"><Icon name="monitor_heart" size={22} /></span>
    <span className="leading-tight"><span className="block text-[15px] font-semibold">WorkPulse</span><span className="block text-[11px] text-subtle">Employee monitoring</span></span>
  </Link>;
}

export function AppShell({ nav, topbarExtra, children }: { nav: NavItem[]; topbarExtra?: React.ReactNode; children: React.ReactNode }) {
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
  async function logout() {
    await endSession(); // closes the monitoring session so logout time is exact
    await signOut(auth);
    router.replace("/");
  }
  const isActive = (n: NavItem) => (n.exact ? pathname === n.href : pathname === n.href || pathname.startsWith(`${n.href}/`));

  const sidebar = <nav className="flex h-full flex-col gap-1 p-4">
    <div className="mb-6 px-2 pt-1"><Brand /></div>
    <p className="px-3 pb-1 text-[11px] font-medium uppercase tracking-wider text-subtle">Menu</p>
    {nav.map(n => <Link key={n.href} href={n.href}
      className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition ${isActive(n) ? "bg-brand-soft text-brand-fg" : "text-muted hover:bg-surface-2 hover:text-fg"}`}>
      <Icon name={n.icon} size={20} filled={isActive(n)} />{n.label}
    </Link>)}
    <div className="mt-auto rounded-xl border border-line bg-surface-2 p-3 text-xs text-muted">
      <div className="mb-1 flex items-center gap-1.5 font-medium text-fg"><Icon name="shield_lock" size={16} />Privacy first</div>
      Only activity counts are recorded — never keystrokes, screenshots or other websites.
    </div>
  </nav>;

  return <div className="min-h-screen lg:pl-64">
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 border-r border-line bg-surface lg:block">{sidebar}</aside>
    {open && <div className="fixed inset-0 z-40 lg:hidden">
      <div className="absolute inset-0 bg-slate-950/50" onClick={() => setOpen(false)} />
      <aside className="absolute inset-y-0 left-0 w-72 border-r border-line bg-surface">{sidebar}</aside>
    </div>}

    <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-line bg-surface/80 px-4 backdrop-blur lg:px-8">
      <button className="btn btn-ghost !p-2 lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu"><Icon name="menu" /></button>
      <div className="lg:hidden"><Brand /></div>
      <div className="ml-auto flex items-center gap-2">
        {topbarExtra}
        <ThemeToggle />
        <div className="relative" ref={menuRef}>
          <button onClick={() => setMenu(m => !m)} className="flex items-center gap-2 rounded-lg p-1 pr-2 hover:bg-surface-2" aria-haspopup="menu" aria-expanded={menu}>
            <Avatar name={name} size={32} />
            <span className="hidden text-left leading-tight sm:block"><span className="block max-w-40 truncate text-sm font-medium">{user.displayName || user.email}</span><span className="block text-[11px] capitalize text-subtle">{claims.role}</span></span>
            <Icon name="expand_more" size={18} className="text-subtle" />
          </button>
          {menu && <div role="menu" className="card absolute right-0 mt-2 w-60 overflow-hidden p-1">
            <div className="border-b border-line px-3 py-2.5"><p className="truncate text-sm font-medium">{user.email}</p><div className="mt-1"><Pill tone={roleTone(claims.role)}>{claims.role}</Pill></div></div>
            <Link href={nav.find(n => n.href.endsWith("/profile"))?.href || "/"} className="flex items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-surface-2" onClick={() => setMenu(false)}><Icon name="account_circle" size={18} />My profile</Link>
            <button onClick={() => void logout()} className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm text-rose-600 hover:bg-surface-2 dark:text-rose-400"><Icon name="logout" size={18} />Sign out</button>
          </div>}
        </div>
      </div>
    </header>
    <main className="mx-auto max-w-7xl space-y-6 p-4 lg:p-8">{children}</main>
  </div>;
}
