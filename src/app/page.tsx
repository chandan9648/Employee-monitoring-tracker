"use client";
import { useEffect } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { homeFor } from "@/components/auth/AuthGate";
import { PublicShell } from "@/components/public/PublicShell";
import { FEATURES } from "@/components/public/content";
import { Icon } from "@/components/ui/Icon";
import { Loading } from "@/components/ui/ui";
import { useAuthClaims } from "@/lib/monitoring/useAuthClaims";

// Public landing page; signed-in members go straight to their dashboard.
export default function Home() {
  const { user, claims, ready } = useAuthClaims();
  const router = useRouter();
  useEffect(() => { if (ready && user && claims?.organizationId) router.replace(homeFor(claims.role)); }, [ready, user, claims, router]);
  if (ready && user && claims?.organizationId) return <div className="min-h-screen"><Loading label="Opening your dashboard…" /></div>;
  return <PublicShell>
    <section className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-14 sm:px-6 lg:grid-cols-2 lg:py-20">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent-fg">Attendance · GPS check-in · Tasks · Reports</p>
        <h1 className="mt-4 text-4xl font-bold leading-tight tracking-tight sm:text-5xl">Know how work is going — <span className="text-brand-fg">without watching over anyone’s shoulder.</span></h1>
        <p className="mt-4 max-w-xl text-lg text-muted">Attendance, GPS office check-in, activity, tasks, leave and reports for your whole company, in one secure workspace of its own.</p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link href="/signup" className="btn btn-accent !px-5 !py-2.5">Register your organization<Icon name="arrow_forward" size={18} /></Link>
          <Link href="/pricing" className="btn btn-outline !px-5 !py-2.5">See pricing</Link>
        </div>
        <p className="mt-4 text-sm text-subtle">Already have an account? <Link href="/login" className="font-medium text-brand-fg hover:underline">Sign in</Link></p>
      </div>
      <div className="flex justify-center"><div className="rounded-3xl bg-white p-6 shadow-xl ring-1 ring-line"><Image src="/logo.png" alt="Work Pulse Analyzer" width={420} height={316} priority className="h-auto w-full max-w-sm" /></div></div>
    </section>
    <section className="border-t border-line bg-surface/50">
      <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <h2 className="text-center text-2xl font-semibold tracking-tight">Everything your HR and managers need</h2>
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map(f => <div key={f.title} className="card p-5"><Icon name={f.icon} className="text-brand-fg" /><p className="mt-2 font-medium">{f.title}</p><p className="mt-1 text-sm text-muted">{f.body}</p></div>)}
        </div>
        <div className="mt-8 text-center"><Link href="/features" className="btn btn-outline">All features</Link></div>
      </div>
    </section>
    <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
      <div className="grid gap-4 sm:grid-cols-3">
        {[["domain", "Your own workspace", "Every company gets an isolated organization. Nobody outside it can see its people or data."],
          ["mail", "Invite your team", "Add HR, managers, tech leads and employees by secure, expiring invitation links."],
          ["verified_user", "Privacy first", "Only activity counts while signed in — never keystrokes, screenshots or browsing history."]].map(([i, t, b]) =>
          <div key={t} className="flex gap-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand-fg"><Icon name={i} /></span><div><p className="font-medium">{t}</p><p className="mt-1 text-sm text-muted">{b}</p></div></div>)}
      </div>
    </section>
  </PublicShell>;
}
