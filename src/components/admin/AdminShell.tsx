"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { signOut } from "firebase/auth";
import { auth } from "@/lib/firebase/client";
import { Icon } from "@/components/ui/Icon";
import { Avatar, Pill, ThemeToggle, roleTone } from "@/components/ui/ui";
import { ConfirmHost, Toaster, confirmDialog } from "@/components/ui/feedback";
import { useAuth } from "@/components/auth/AuthGate";
import { monitoringFetch } from "@/lib/monitoring/client";
import type { Permission } from "@/lib/admin/permissions";

// ---------- admin context (role, permissions, unread alerts, people for search) ----------
export type SubscriptionSummary = { status: string; allowed: boolean; reason: string; accessUntil: number | null; planId: string | null; trialEndsAt: number | null };
export type AdminMe = { uid: string; role: string; organizationId: string; permissions: Permission[]; assignableRoles: string[]; companyName: string | null; locations: string[]; name: string | null; platformAdmin: boolean; subscription: SubscriptionSummary };
export type LiteEmployee = { uid: string; employeeId: string; name: string; email: string; department: string; designation: string; role: string; active: boolean };
type Ctx = { me: AdminMe; can: (p: Permission) => boolean; unread: number; refreshUnread: () => void; people: LiteEmployee[] | null; loadPeople: (force?: boolean) => void };
const AdminCtx = createContext<Ctx | null>(null);
export function useAdmin() {
  const v = useContext(AdminCtx);
  if (!v) throw new Error("useAdmin must be used inside <AdminShell>");
  return v;
}

/** `platform` items are shown only to platform (SaaS operator) admins; the API checks the claim again. */
type NavItem = { href: string; label: string; icon: string; perm: Permission[]; exact?: boolean; platform?: boolean };
export const ADMIN_SECTIONS: { title: string; items: NavItem[] }[] = [
  { title: "Main", items: [
    { href: "/admin/onboarding", label: "Getting Started", icon: "rocket_launch", perm: ["billing.manage"] },
    { href: "/admin", label: "Dashboard", icon: "space_dashboard", perm: ["employees.view", "monitoring.view", "attendance.view"], exact: true },
    { href: "/admin/employees", label: "Employee Management", icon: "group", perm: ["employees.view"] },
    { href: "/admin/invitations", label: "Users & Invitations", icon: "person_add", perm: ["employees.create"] },
    { href: "/admin/monitoring", label: "Live Monitoring", icon: "sensors", perm: ["monitoring.view"] },
    { href: "/admin/attendance", label: "Attendance Management", icon: "event_available", perm: ["attendance.view"] },
    { href: "/admin/breaks", label: "Break Management", icon: "coffee", perm: ["breaks.view"] }
  ] },
  { title: "Workforce", items: [
    { href: "/admin/tasks", label: "Task Management", icon: "task_alt", perm: ["tasks.view", "tasks.assign"] },
    { href: "/admin/leaves", label: "Leave Management", icon: "beach_access", perm: ["leave.view", "leave.approve"] },
    { href: "/admin/performance", label: "Performance Analytics", icon: "insights", perm: ["performance.view"] },
    { href: "/admin/departments", label: "Departments", icon: "corporate_fare", perm: ["departments.manage", "employees.view"] },
    { href: "/admin/teams", label: "Teams", icon: "groups", perm: ["departments.manage"] }
  ] },
  { title: "Reports", items: [
    { href: "/admin/reports", label: "Reports & Analytics", icon: "analytics", perm: ["reports.view"] },
    { href: "/admin/exports", label: "Export Center", icon: "download", perm: ["reports.export"] }
  ] },
  { title: "System", items: [
    { href: "/admin/notifications", label: "Notifications", icon: "notifications", perm: ["notifications.view"] },
    { href: "/admin/roles", label: "Roles & Permissions", icon: "admin_panel_settings", perm: ["roles.manage", "audit.view", "settings.manage"] },
    { href: "/admin/audit", label: "Audit Logs", icon: "policy", perm: ["audit.view"] },
    { href: "/admin/organization", label: "Organization Profile", icon: "domain_verification", perm: ["settings.manage"] },
    { href: "/admin/settings", label: "System Settings", icon: "settings", perm: ["settings.manage", "notifications.view"] }
  ] },
  { title: "Billing", items: [
    { href: "/admin/billing", label: "Subscription & Billing", icon: "credit_card", perm: ["billing.view", "billing.manage"] },
    { href: "/admin/platform", label: "Platform Admin", icon: "domain", perm: [], platform: true }
  ] }
];

function Brand({ compact }: { compact?: boolean }) {
  return <Link href="/admin" className="flex items-center gap-2.5">
    <span className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-xl bg-white p-0.5 shadow-sm ring-1 ring-line"><Image src="/logo-mark.png" alt="" width={64} height={64} className="h-full w-full object-contain" priority /></span>
    {!compact && <span className="leading-tight"><span className="block text-[15px] font-semibold">Work Pulse Analyzer</span><span className="block text-[11px] font-medium uppercase tracking-wider text-accent">Admin console</span></span>}
  </Link>;
}

/** Admin area chrome: grouped, collapsible sidebar; top bar with global search, alerts, theme and account menu. */
export function AdminShell({ children }: { children: React.ReactNode }) {
  const { user, claims } = useAuth();
  const [me, setMe] = useState<AdminMe | null>(null);
  const [error, setError] = useState("");
  const [unread, setUnread] = useState(0);
  const [people, setPeople] = useState<LiteEmployee[] | null>(null);

  useEffect(() => {
    monitoringFetch("/api/admin/me", undefined, "GET").then(setMe).catch(e => setError(e instanceof Error ? e.message : "Could not load your permissions."));
    // Admin sign-in is audit-logged once per browser session.
    const key = `admin-login-logged:${user.uid}`;
    try { if (!sessionStorage.getItem(key)) { sessionStorage.setItem(key, "1"); void monitoringFetch("/api/admin/audit-logs", { event: "login" }).catch(() => {}); } } catch { /* storage blocked */ }
  }, [user.uid]);

  const canNotify = !!me?.permissions.includes("notifications.view");
  const refreshUnread = useCallback(() => {
    if (!canNotify) return;
    monitoringFetch("/api/admin/notifications?count=1", undefined, "GET").then(r => setUnread(r.unread)).catch(() => {});
  }, [canNotify]);
  useEffect(() => {
    refreshUnread();
    const t = setInterval(() => { if (document.visibilityState === "visible") refreshUnread(); }, 60_000);
    return () => clearInterval(t);
  }, [refreshUnread]);
  const loadPeople = useCallback((force = false) => {
    if (people && !force) return;
    monitoringFetch("/api/admin/employees?lite=1", undefined, "GET").then(r => setPeople(r.items)).catch(() => setPeople([]));
  }, [people]);

  const ctx = useMemo<Ctx | null>(() => me && { me, can: p => me.permissions.includes(p), unread, refreshUnread, people, loadPeople }, [me, unread, refreshUnread, people, loadPeople]);
  if (error) return <div className="grid min-h-screen place-items-center p-6"><div className="card max-w-md p-6 text-sm"><p className="font-medium">Couldn’t open the admin console</p><p className="mt-1 text-muted">{error}</p></div></div>;
  if (!ctx) return <div className="admin-panel min-h-screen" aria-busy="true"><div className="flex h-screen items-center justify-center gap-2 text-sm text-muted"><Icon name="progress_activity" className="animate-spin" />Loading console…</div></div>;
  return <AdminCtx.Provider value={ctx}><Frame role={claims.role}>{children}</Frame><Toaster /><ConfirmHost /></AdminCtx.Provider>;
}

function Frame({ children, role }: { children: React.ReactNode; role: string }) {
  const { user } = useAuth();
  const { can, unread, me } = useAdmin();
  const pathname = usePathname();
  const router = useRouter();
  const [mobile, setMobile] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [menu, setMenu] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => { try { setCollapsed(localStorage.getItem("admin-sidebar") === "collapsed"); } catch { /* ignore */ } }, []);
  useEffect(() => setMobile(false), [pathname]);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenu(false); };
    document.addEventListener("mousedown", close); return () => document.removeEventListener("mousedown", close);
  }, []);
  // A new organization that has never subscribed starts on the Getting Started checklist instead of an empty dashboard.
  useEffect(() => { if (pathname === "/admin" && me.subscription.status === "none" && !me.subscription.allowed && can("billing.manage")) router.replace("/admin/onboarding"); }, [pathname, me.subscription, can, router]);
  const toggle = () => setCollapsed(c => { try { localStorage.setItem("admin-sidebar", c ? "open" : "collapsed"); } catch { /* ignore */ } return !c; });

  const sections = ADMIN_SECTIONS.map(s => ({ ...s, items: s.items.filter(i => (i.platform ? me.platformAdmin : i.perm.some(can))) })).filter(s => s.items.length);
  const isActive = (n: NavItem) => (n.exact ? pathname === n.href : pathname === n.href || pathname.startsWith(`${n.href}/`));
  const badge = (href: string) => (href === "/admin/notifications" ? unread : 0);

  async function logout() {
    setMenu(false);
    if (!(await confirmDialog({ title: "Sign out?", body: "You’ll need to sign in again to use the admin console.", confirmLabel: "Sign out", tone: "danger" }))) return;
    setSigningOut(true);
    await monitoringFetch("/api/admin/audit-logs", { event: "logout" }).catch(() => {});
    try { sessionStorage.removeItem(`admin-login-logged:${user.uid}`); } catch { /* ignore */ }
    await signOut(auth).catch(() => setSigningOut(false));
    router.replace("/login");
  }

  const nav = (compact: boolean) => <nav className="flex h-full flex-col overflow-y-auto overflow-x-hidden p-3" aria-label="Admin">
    <div className={`mb-5 flex items-center pt-1 ${compact ? "justify-center" : "justify-between px-2"}`}><Brand compact={compact} /></div>
    {sections.map(s => <div key={s.title} className="mb-4">
      {compact ? <div className="mx-auto mb-1 h-px w-6 bg-line" /> : <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-subtle">{s.title}</p>}
      {s.items.map(n => {
        const active = isActive(n), b = badge(n.href);
        return <Link key={n.href} href={n.href} aria-current={active ? "page" : undefined} title={compact ? n.label : undefined}
          className={`relative mb-0.5 flex items-center gap-3 rounded-lg py-2 text-sm font-medium transition ${compact ? "justify-center px-2" : "px-3"} ${active ? "bg-accent-soft text-accent-fg" : "text-muted hover:bg-surface-2 hover:text-fg"}`}>
          {active && <span className="absolute inset-y-1.5 left-0 w-1 rounded-r bg-accent" />}
          <Icon name={n.icon} size={20} filled={active} />
          {!compact && <span className="truncate">{n.label}</span>}
          {b > 0 && (compact ? <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-accent" /> : <span className="ml-auto min-w-5 rounded-full bg-accent px-1.5 text-center text-[11px] font-semibold leading-5 text-white">{b > 99 ? "99+" : b}</span>)}
        </Link>;
      })}
    </div>)}
  </nav>;

  return <div className={`admin-panel min-h-screen overflow-x-clip transition-[padding] ${collapsed ? "lg:pl-[72px]" : "lg:pl-64"}`}>
    <aside className={`fixed inset-y-0 left-0 z-30 hidden border-r border-line bg-surface transition-[width] lg:block ${collapsed ? "w-[72px]" : "w-64"}`}>{nav(collapsed)}</aside>
    {mobile && <div className="fixed inset-0 z-40 lg:hidden">
      <div className="absolute inset-0 bg-slate-950/50" onClick={() => setMobile(false)} />
      <aside className="absolute inset-y-0 left-0 w-72 max-w-[85vw] border-r border-line bg-surface">{nav(false)}</aside>
    </div>}

    <header className="sticky top-0 z-20 flex h-16 items-center gap-1.5 border-b border-line bg-surface/85 px-2 backdrop-blur sm:gap-2 sm:px-3 lg:px-6">
      <button className="btn btn-ghost shrink-0 !p-2 lg:hidden" onClick={() => setMobile(true)} aria-label="Open menu"><Icon name="menu" /></button>
      <button className="btn btn-ghost hidden !p-2 lg:inline-flex" onClick={toggle} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} title={collapsed ? "Expand sidebar" : "Collapse sidebar"}><Icon name={collapsed ? "left_panel_open" : "left_panel_close"} /></button>
      <GlobalSearch sections={sections} />
      <div className="ml-auto flex shrink-0 items-center gap-0.5 sm:gap-1">
        {can("notifications.view") && <Link href="/admin/notifications" className="btn btn-ghost relative !p-2" aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}>
          <Icon name="notifications" size={22} filled={unread > 0} />
          {unread > 0 && <span className="absolute right-1 top-1 grid min-w-4 place-items-center rounded-full bg-accent px-1 text-[10px] font-semibold leading-4 text-white">{unread > 9 ? "9+" : unread}</span>}
        </Link>}
        <ThemeToggle />
        <div className="relative" ref={menuRef}>
          <button onClick={() => setMenu(m => !m)} className="flex items-center gap-2 rounded-lg p-1 pr-2 hover:bg-surface-2" aria-haspopup="menu" aria-expanded={menu}>
            <Avatar name={user.displayName || user.email || "?"} size={32} />
            <span className="hidden text-left leading-tight sm:block"><span className="block max-w-40 truncate text-sm font-medium">{user.displayName || user.email}</span><span className="block text-[11px] capitalize text-subtle">{role.replace("_", " ")}</span></span>
            <Icon name="expand_more" size={18} className="text-subtle" />
          </button>
          {menu && <div role="menu" className="card absolute right-0 mt-2 w-60 max-w-[calc(100vw-1rem)] overflow-hidden p-1">
            <div className="border-b border-line px-3 py-2.5"><p className="truncate text-sm font-medium">{user.email}</p><div className="mt-1"><Pill tone={roleTone(role)}>{role.replace("_", " ")}</Pill></div></div>
            <Link href="/admin/profile" className="flex items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-surface-2" onClick={() => setMenu(false)}><Icon name="account_circle" size={18} />My profile</Link>
            <button onClick={() => void logout()} className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm text-rose-600 hover:bg-surface-2 dark:text-rose-400"><Icon name="logout" size={18} />Sign out</button>
          </div>}
        </div>
      </div>
    </header>
    <main className="mx-auto min-w-0 max-w-[1500px] space-y-6 p-3 sm:p-4 lg:p-8"><SubscriptionBanner />{children}</main>
    {signingOut && <div className="fixed inset-0 z-[80] grid place-items-center bg-slate-950/50 backdrop-blur-sm" role="status"><div className="card flex items-center gap-3 px-5 py-4"><Icon name="progress_activity" size={22} className="animate-spin text-brand-fg" />Signing out…</div></div>}
  </div>;
}

/** Ctrl/⌘+K search across pages and employees. Arrow keys + Enter to open. */
function GlobalSearch({ sections }: { sections: { items: NavItem[] }[] }) {
  const { people, loadPeople, can } = useAdmin();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); inputRef.current?.focus(); } };
    const onDown = (e: MouseEvent) => { if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false); };
    window.addEventListener("keydown", onKey); document.addEventListener("mousedown", onDown);
    return () => { window.removeEventListener("keydown", onKey); document.removeEventListener("mousedown", onDown); };
  }, []);
  const term = q.trim().toLowerCase();
  const results = useMemo(() => {
    if (!term) return [];
    const pages = sections.flatMap(s => s.items).filter(i => i.label.toLowerCase().includes(term)).map(i => ({ key: i.href, icon: i.icon, label: i.label, sub: "Page", href: i.href }));
    const emps = can("employees.view") ? (people || []).filter(p => [p.name, p.email, p.employeeId, p.department, p.designation].some(v => v?.toLowerCase().includes(term))).slice(0, 8)
      .map(p => ({ key: p.uid, icon: "person", label: p.name, sub: [p.employeeId, p.department || p.designation, p.active ? "" : "inactive"].filter(Boolean).join(" · "), href: `/admin/employees/${p.uid}` })) : [];
    return [...pages.slice(0, 5), ...emps];
  }, [term, sections, people, can]);
  const go = (href: string) => { setOpen(false); setQ(""); router.push(href); };
  return <div ref={wrapRef} className="relative min-w-0 flex-1 sm:max-w-md">
    <Icon name="search" size={20} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-subtle" />
    <input ref={inputRef} value={q} onChange={e => { setQ(e.target.value); setOpen(true); setSel(0); }} onFocus={() => { setOpen(true); loadPeople(); }}
      onKeyDown={e => {
        if (e.key === "ArrowDown") { e.preventDefault(); setSel(s => Math.min(results.length - 1, s + 1)); }
        else if (e.key === "ArrowUp") { e.preventDefault(); setSel(s => Math.max(0, s - 1)); }
        else if (e.key === "Enter" && results[sel]) go(results[sel].href);
        else if (e.key === "Escape") { setOpen(false); inputRef.current?.blur(); }
      }}
      placeholder="Search…" aria-label="Search" role="combobox" aria-expanded={open && !!term} aria-controls="global-search-results"
      className="input !bg-surface-2 !py-2 !pl-10 sm:!pr-14" />
    <kbd className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 rounded border border-line px-1.5 text-[10px] text-subtle sm:block">Ctrl K</kbd>
    {open && term && <div id="global-search-results" role="listbox" className="card absolute left-0 right-0 top-full z-40 mt-2 max-h-96 overflow-auto p-1">
      {!results.length ? <p className="px-3 py-3 text-sm text-muted">{people === null && can("employees.view") ? "Loading…" : "No matches"}</p>
        : results.map((r, i) => <button key={r.key} role="option" aria-selected={i === sel} onMouseEnter={() => setSel(i)} onClick={() => go(r.href)}
          className={`flex w-full items-center gap-3 rounded-md px-3 py-2 text-left text-sm ${i === sel ? "bg-surface-2" : ""}`}>
          <Icon name={r.icon} size={18} className="text-subtle" /><span className="min-w-0 flex-1"><span className="block truncate font-medium">{r.label}</span><span className="block truncate text-xs text-subtle">{r.sub}</span></span>
          <Icon name="north_east" size={16} className="text-subtle" />
        </button>)}
    </div>}
  </div>;
}

/**
 * Billing state across the console: restricted access, failed payment grace, trial countdown, scheduled cancellation.
 * The server enforces access (HTTP 402); this only explains it and links to Billing, which always stays reachable.
 */
function SubscriptionBanner() {
  const { me, can } = useAdmin();
  const pathname = usePathname();
  const s = me.subscription;
  if (pathname.startsWith("/admin/billing") || pathname.startsWith("/admin/platform") || pathname.startsWith("/admin/onboarding")) return null;
  const until = s.accessUntil ? new Date(s.accessUntil).toLocaleDateString(undefined, { dateStyle: "medium" }) : null;
  const daysLeft = s.trialEndsAt ? Math.max(0, Math.ceil((s.trialEndsAt - Date.now()) / 86_400_000)) : null;
  let tone: "rose" | "amber" | "blue" | null = null, text = "";
  if (!s.allowed) { tone = "rose"; text = s.reason; }
  else if (s.reason.includes("enforcement is off")) return null;
  else if (s.status === "pending") { tone = "amber"; text = `A recurring payment failed. Access continues${until ? ` until ${until}` : ""} while Razorpay retries.`; }
  else if (s.status === "cancelled") { tone = "amber"; text = `Your subscription is cancelled. Access continues${until ? ` until ${until}` : ""}.`; }
  else if (s.status === "free_trial" && daysLeft !== null) { tone = "blue"; text = `Free plan: ${daysLeft} day${daysLeft === 1 ? "" : "s"} left. Buy a paid plan before it ends to keep access.`; }
  else if (s.status === "trialing" && daysLeft !== null) { tone = "blue"; text = `Free trial: ${daysLeft} day${daysLeft === 1 ? "" : "s"} left. The first charge happens automatically when it ends.`; }
  if (!tone) return null;
  const styles = { rose: "bg-rose-500/10 text-rose-700 dark:text-rose-300", amber: "bg-amber-500/10 text-amber-700 dark:text-amber-300", blue: "bg-blue-500/10 text-blue-700 dark:text-blue-300" }[tone];
  return <div role={tone === "rose" ? "alert" : "status"} className={`flex flex-wrap items-center gap-3 rounded-lg px-4 py-3 text-sm ${styles}`}>
    <Icon name={tone === "rose" ? "lock" : tone === "amber" ? "warning" : "hourglass_top"} size={20} />
    <span className="min-w-0 flex-1">{text}</span>
    {(can("billing.view") || can("billing.manage")) ? <Link href="/admin/billing" className="btn btn-sm btn-primary">Open billing</Link> : <span className="text-xs">Ask your Super Admin to update billing.</span>}
  </div>;
}
