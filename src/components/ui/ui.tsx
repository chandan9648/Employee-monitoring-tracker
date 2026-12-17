"use client";
import { useEffect } from "react";
import { Icon } from "@/components/ui/Icon";
import { setTheme, useTheme } from "@/lib/theme";
import { initials } from "@/lib/format";

export function ThemeToggle() {
  const theme = useTheme();
  const next = theme === "dark" ? "light" : "dark";
  // Inline SVG (not the icon font), so a sun / moon always shows, never the icon's name as text.
  return <button type="button" onClick={() => setTheme(next)} className="btn btn-ghost !p-2" aria-label={`Switch to ${next} mode`} title={`Switch to ${next} mode`}>
    {theme === "dark"
      ? <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" /></svg>
      : <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" /></svg>}
  </button>;
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: React.ReactNode; actions?: React.ReactNode }) {
  return <div className="flex flex-wrap items-end justify-between gap-4">
    <div><h1 className="text-2xl font-semibold tracking-tight">{title}</h1>{subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}</div>
    {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
  </div>;
}

export function Card({ title, icon, actions, children, className = "", bodyClass = "p-5" }:
  { title?: React.ReactNode; icon?: string; actions?: React.ReactNode; children: React.ReactNode; className?: string; bodyClass?: string }) {
  return <section className={`card ${className}`}>
    {(title || actions) && <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3.5">
      <h2 className="flex items-center gap-2 text-sm font-semibold">{icon && <Icon name={icon} size={18} className="text-brand-fg" />}{title}</h2>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>}
    <div className={bodyClass}>{children}</div>
  </section>;
}

const TONES = {
  blue: "bg-blue-500/10 text-blue-600 dark:text-blue-300",
  green: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-300",
  amber: "bg-amber-500/10 text-amber-600 dark:text-amber-300",
  violet: "bg-violet-500/10 text-violet-600 dark:text-violet-300",
  rose: "bg-rose-500/10 text-rose-600 dark:text-rose-300",
  slate: "bg-slate-500/10 text-slate-600 dark:text-slate-300"
} as const;
export type Tone = keyof typeof TONES;

export function StatCard({ icon, label, value, sub, tone = "blue" }: { icon: string; label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: Tone }) {
  return <div className="card p-5">
    <div className="flex items-start justify-between gap-3">
      <p className="text-sm text-muted">{label}</p>
      <span className={`grid h-9 w-9 place-items-center rounded-lg ${TONES[tone]}`}><Icon name={icon} size={20} /></span>
    </div>
    <p className="mt-2 text-2xl font-semibold tracking-tight">{value}</p>
    {sub && <p className="mt-1 text-xs text-subtle">{sub}</p>}
  </div>;
}

// Status always carries an icon and a word, never colour alone.
const STATUS: Record<string, { tone: Tone; icon: string; label: string }> = {
  active: { tone: "green", icon: "radio_button_checked", label: "Active" },
  suspended: { tone: "rose", icon: "block", label: "Suspended" },
  idle: { tone: "amber", icon: "hourglass_empty", label: "Idle" },
  on_break: { tone: "violet", icon: "coffee", label: "On break" },
  disconnected: { tone: "amber", icon: "wifi_off", label: "Disconnected" },
  offline: { tone: "slate", icon: "circle", label: "Offline" },
  ended: { tone: "slate", icon: "logout", label: "Ended" },
  disabled: { tone: "rose", icon: "block", label: "Disabled" },
  present: { tone: "green", icon: "check_circle", label: "Present" },
  absent: { tone: "rose", icon: "cancel", label: "Absent" },
  enabled: { tone: "green", icon: "check_circle", label: "Enabled" },
  // Employee panel: attendance days, leave, tasks and tickets.
  half_day: { tone: "amber", icon: "contrast", label: "Half day" },
  leave: { tone: "violet", icon: "beach_access", label: "Leave" },
  weekend: { tone: "slate", icon: "weekend", label: "Weekend" },
  holiday: { tone: "blue", icon: "celebration", label: "Holiday" },
  upcoming: { tone: "slate", icon: "schedule", label: "Upcoming" },
  in_progress: { tone: "blue", icon: "pending", label: "In progress" },
  pending: { tone: "amber", icon: "hourglass_top", label: "Pending" },
  approved: { tone: "green", icon: "check_circle", label: "Approved" },
  rejected: { tone: "rose", icon: "cancel", label: "Rejected" },
  cancelled: { tone: "slate", icon: "block", label: "Cancelled" },
  completed: { tone: "green", icon: "task_alt", label: "Completed" },
  open: { tone: "blue", icon: "mark_email_unread", label: "Open" },
  resolved: { tone: "green", icon: "check_circle", label: "Resolved" },
  closed: { tone: "slate", icon: "lock", label: "Closed" },
  // Admin panel
  overdue: { tone: "rose", icon: "alarm", label: "Overdue" },
  success: { tone: "green", icon: "check_circle", label: "Success" },
  failure: { tone: "rose", icon: "error", label: "Failed" },
  denied: { tone: "rose", icon: "gpp_bad", label: "Denied" },
  inactive: { tone: "slate", icon: "block", label: "Inactive" },
  // Billing
  none: { tone: "slate", icon: "remove_circle_outline", label: "No subscription" },
  created: { tone: "slate", icon: "pending", label: "Awaiting authorization" },
  trialing: { tone: "blue", icon: "hourglass_top", label: "Trial" },
  free_trial: { tone: "blue", icon: "redeem", label: "Free plan" },
  authenticated: { tone: "blue", icon: "verified", label: "Authorized" },
  halted: { tone: "rose", icon: "pause_circle", label: "Halted" },
  paused: { tone: "amber", icon: "pause", label: "Paused" },
  expired: { tone: "rose", icon: "event_busy", label: "Expired" },
  captured: { tone: "green", icon: "check_circle", label: "Paid" },
  failed: { tone: "rose", icon: "error", label: "Failed" },
  processed: { tone: "green", icon: "check_circle", label: "Processed" },
  ignored: { tone: "slate", icon: "do_not_disturb_on", label: "Ignored" },
  processing: { tone: "blue", icon: "progress_activity", label: "Processing" },
  refunded: { tone: "slate", icon: "undo", label: "Refunded" }
};
export function StatusBadge({ status }: { status: string }) {
  const s = STATUS[status] || { tone: "slate" as Tone, icon: "circle", label: status };
  return <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${TONES[s.tone]}`}>
    <Icon name={s.icon} size={14} filled={status === "active"} />{s.label}
  </span>;
}
export function Pill({ children, tone = "slate" }: { children: React.ReactNode; tone?: Tone }) {
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium capitalize ${TONES[tone]}`}>{children}</span>;
}
export const roleTone = (role: string): Tone => role === "super_admin" ? "rose" : role === "admin" ? "violet" : role === "hr" ? "blue" : role === "manager" ? "amber" : role === "tech" ? "green" : "slate";

export function Avatar({ name, size = 36, src }: { name: string; size?: number; src?: string | null }) {
  // eslint-disable-next-line @next/next/no-img-element -- small data-URL photo, nothing for next/image to optimise
  if (src) return <img src={src} alt="" width={size} height={size} className="shrink-0 rounded-full object-cover" style={{ width: size, height: size }} />;
  // Stable per-person tint from the name, for quick visual scanning in lists.
  const hues = ["bg-blue-500/15 text-blue-700 dark:text-blue-300", "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300", "bg-violet-500/15 text-violet-700 dark:text-violet-300", "bg-amber-500/15 text-amber-700 dark:text-amber-300", "bg-rose-500/15 text-rose-700 dark:text-rose-300", "bg-cyan-500/15 text-cyan-700 dark:text-cyan-300"];
  const h = [...name].reduce((a, c) => a + c.charCodeAt(0), 0) % hues.length;
  return <span className={`grid shrink-0 place-items-center rounded-full font-semibold ${hues[h]}`} style={{ width: size, height: size, fontSize: size * 0.38 }}>{initials(name)}</span>;
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/50 p-4 backdrop-blur-sm" onClick={onClose}>
    <div role="dialog" aria-modal="true" aria-label={title} className={`card w-full ${wide ? "max-w-2xl" : "max-w-md"} max-h-[90vh] overflow-auto`} onClick={e => e.stopPropagation()}>
      <div className="flex items-center justify-between border-b border-line px-5 py-4">
        <h2 className="font-semibold">{title}</h2>
        <button onClick={onClose} className="btn btn-ghost !p-1.5" aria-label="Close"><Icon name="close" size={20} /></button>
      </div>
      <div className="p-5">{children}</div>
    </div>
  </div>;
}

export function Alert({ children, tone = "amber", action }: { children: React.ReactNode; tone?: "amber" | "rose" | "green" | "blue"; action?: React.ReactNode }) {
  const t = { amber: ["warning", TONES.amber], rose: ["error", TONES.rose], green: ["check_circle", TONES.green], blue: ["info", TONES.blue] }[tone];
  return <div className={`flex items-start gap-2 rounded-lg px-3.5 py-3 text-sm ${t[1]}`}>
    <Icon name={t[0]} size={18} className="mt-px" /><div className="flex-1">{children}</div>{action}
  </div>;
}
/** Error from an API call; shows the Firestore "create index" link when the server sent one. */
export function ErrorBox({ message, indexUrl }: { message: string; indexUrl?: string }) {
  return <Alert>{message}{indexUrl && <> <a href={indexUrl} target="_blank" rel="noreferrer" className="font-medium underline">Create the index in Firebase →</a></>}</Alert>;
}

export function Empty({ icon, title, children }: { icon: string; title: string; children?: React.ReactNode }) {
  return <div className="flex flex-col items-center px-6 py-12 text-center">
    <span className="mb-3 grid h-12 w-12 place-items-center rounded-full bg-surface-2 text-subtle"><Icon name={icon} size={26} /></span>
    <p className="font-medium">{title}</p>{children && <div className="mt-1 max-w-sm text-sm text-muted">{children}</div>}
  </div>;
}

export function Loading({ label = "Loading…" }: { label?: string }) {
  return <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted"><Icon name="progress_activity" size={20} className="animate-spin" />{label}</div>;
}

export function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return <div><dt className="text-xs text-subtle">{label}</dt><dd className="mt-1 text-sm">{value}</dd></div>;
}

/** Segmented control, e.g. a date-range preset picker. */
export function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: [T, string][] }) {
  return <div className="inline-flex rounded-lg border border-line bg-surface p-0.5">
    {options.map(([v, l]) => <button key={v} onClick={() => onChange(v)}
      className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${value === v ? "bg-brand text-white" : "text-muted hover:text-fg"}`}>{l}</button>)}
  </div>;
}
