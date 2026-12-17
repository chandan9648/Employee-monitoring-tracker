import Link from "next/link";
import { PublicShell } from "@/components/public/PublicShell";
import { FEATURES } from "@/components/public/content";
import { Icon } from "@/components/ui/Icon";

export const metadata = { title: "Features | Work Pulse Analyzer" };

export default function Features() {
  return <PublicShell>
    <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
      <div className="mx-auto max-w-2xl text-center">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Features</h1>
        <p className="mt-3 text-muted">Everything included in every plan. Plans differ only in how many employees you can add.</p>
      </div>
      <div className="mt-10 grid gap-5 md:grid-cols-2">
        {FEATURES.map(f => <div key={f.title} className="card flex gap-4 p-6">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand-fg"><Icon name={f.icon} /></span>
          <div><h2 className="font-semibold">{f.title}</h2><p className="mt-1 text-sm text-muted">{f.body}</p>
            <ul className="mt-3 space-y-1 text-sm">{f.points.map(p => <li key={p} className="flex items-center gap-2"><Icon name="check" size={16} className="text-accent-fg" />{p}</li>)}</ul></div>
        </div>)}
      </div>
      <div className="mt-12 flex justify-center gap-3"><Link href="/signup" className="btn btn-accent">Register your organization</Link><Link href="/pricing" className="btn btn-outline">Pricing</Link></div>
    </div>
  </PublicShell>;
}
