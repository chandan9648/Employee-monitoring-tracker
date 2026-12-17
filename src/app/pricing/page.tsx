"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Icon } from "@/components/ui/Icon";
import { Loading } from "@/components/ui/ui";
import { PublicShell } from "@/components/public/PublicShell";
import { type Cycle, CycleToggle, type FreePlan, type PublicPlan, PricingCards } from "@/components/billing/PricingCards";

type Resp = { plans: PublicPlan[]; freePlan: FreePlan; trial: { enabled: boolean; days: number } };

/** Public pricing page. Prices come from the server's plan configuration; subscribing happens after sign-in. */
export default function Pricing() {
  const [data, setData] = useState<Resp | null>(null);
  const [error, setError] = useState("");
  const [cycle, setCycle] = useState<Cycle>("monthly");
  useEffect(() => { fetch("/api/billing/plans").then(r => r.ok ? r.json() : Promise.reject(new Error("Couldn’t load plans"))).then(setData).catch(e => setError(e.message)); }, []);
  return <PublicShell>
    <main className="mx-auto max-w-6xl space-y-10 px-4 pb-16 pt-6 sm:px-6">
      <div className="mx-auto max-w-2xl pt-6 text-center">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Simple pricing for your whole company</h1>
        <p className="mt-3 text-muted">One subscription per company covers every employee up to your plan’s limit. Paid plans are billed at checkout, monthly or yearly, renewed automatically, cancel any time.{data?.freePlan.isActive && ` Or start with the free plan for ${data.freePlan.days} days — no payment details needed.`}</p>
      </div>
      <div className="flex justify-center"><CycleToggle value={cycle} onChange={setCycle} /></div>
      {error ? <p className="text-center text-sm text-rose-600">{error}</p> : !data ? <Loading /> :
        <PricingCards plans={data.plans} cycle={cycle} free={data.freePlan} freeAction={<Link href="/signup" className="btn btn-accent w-full">Start free</Link>}
          action={() => <Link href="/signup" className="btn btn-primary w-full">Buy now</Link>} />}
      <div className="mx-auto grid max-w-4xl gap-4 text-sm sm:grid-cols-3">
        {[["lock", "Secure payments", "Cards, UPI AutoPay and e-mandates through Razorpay. We never store card or bank details."],
          ["event_repeat", "Automatic renewal", "You authorize once; renewals are charged automatically with email receipts from Razorpay."],
          ["swap_vert", "Change any time", "Upgrade, downgrade or cancel from your billing page. Your data is always kept."]].map(([i, t, b]) =>
          <div key={t} className="card p-5"><Icon name={i} className="text-brand-fg" /><p className="mt-2 font-medium">{t}</p><p className="mt-1 text-muted">{b}</p></div>)}
      </div>
      <p className="text-center text-xs text-subtle">Prices in INR. Taxes as applicable. Register your organization, then its Super Admin chooses a plan from Subscription &amp; Billing.</p>
    </main>
  </PublicShell>;
}
