"use client";
import Link from "next/link";
import { Icon } from "@/components/ui/Icon";
import { Card, PageHeader } from "@/components/ui/ui";
import { useAdmin } from "@/components/admin/AdminShell";
import { useApi } from "@/lib/useApi";

type Step = { done: boolean; title: string; body: string; href: string; cta: string; icon: string };

/** First-run checklist for a newly registered organization. */
export default function Onboarding() {
  const { me } = useAdmin();
  const invites = useApi<{ items: { status: string }[] }>("/api/admin/invitations");
  const sub = me.subscription;
  const subscribed = ["active", "trialing", "authenticated", "pending", "free_trial"].includes(sub.status) && sub.allowed;
  const invited = (invites.data?.items || []).length > 0;
  const steps: Step[] = [
    { done: true, title: "Create your organization", body: `${me.companyName || "Your organization"} is registered and you are its Super Admin.`, href: "/admin/organization", cta: "View profile", icon: "domain" },
    { done: subscribed, title: "Choose a plan", body: subscribed ? `Plan active (${sub.status}).` : "Pick a plan to unlock attendance, monitoring and reports. Start with the free 7-day plan (₹0, no payment details) or buy a paid plan.", href: "/admin/billing/plans", cta: subscribed ? "Manage plan" : "Choose a plan", icon: "credit_card" },
    { done: false, title: "Set up your office", body: "Office location, GPS verification radius, working days and hours, time-off policy.", href: "/admin/settings", cta: "Open settings", icon: "location_on" },
    { done: false, title: "Review departments", body: "We created Management, Human Resources, Technology and Operations. Rename or add your own.", href: "/admin/departments", cta: "Departments", icon: "corporate_fare" },
    { done: invited, title: "Invite your team", body: "Invite HR, managers, tech leads and employees. Each person gets a secure link that expires in 7 days.", href: "/admin/invitations", cta: "Invite people", icon: "person_add" },
    { done: false, title: "Create teams", body: "Group people under Manager or Tech leads so they can follow their team.", href: "/admin/teams", cta: "Teams", icon: "groups" }
  ];
  const doneCount = steps.filter(s => s.done).length;
  return <div className="mx-auto max-w-3xl space-y-6">
    <PageHeader title="Getting started" subtitle={`${doneCount} of ${steps.length} steps done. You can come back here any time from the menu.`} />
    {!subscribed && <div className="rounded-xl bg-accent-soft p-4 text-sm"><p className="font-medium text-accent-fg">Next: choose a plan</p><p className="mt-1 text-muted">Until a plan is active, only billing, settings, invitations and account pages are available.</p></div>}
    <Card bodyClass="p-0"><ol className="divide-y divide-line">{steps.map((s, i) => <li key={s.title} className="flex items-start gap-4 p-5">
      <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full ${s.done ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300" : "bg-surface-2 text-muted"}`}>{s.done ? <Icon name="check" size={20} /> : <span className="text-sm font-semibold">{i + 1}</span>}</span>
      <div className="flex-1"><p className="font-medium">{s.title}</p><p className="mt-0.5 text-sm text-muted">{s.body}</p></div>
      <Link href={s.href} className={`btn ${!s.done && i === steps.findIndex(x => !x.done) ? "btn-accent" : "btn-outline"} btn-sm shrink-0`}><Icon name={s.icon} size={16} />{s.cta}</Link>
    </li>)}</ol></Card>
  </div>;
}
