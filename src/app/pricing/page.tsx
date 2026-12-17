"use client";
import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { Icon } from "@/components/ui/Icon";
import { Loading, ThemeToggle } from "@/components/ui/ui";
import { type Cycle, CycleToggle, type PublicPlan, PricingCards } from "@/components/billing/PricingCards";

type Resp = { plans: PublicPlan[]; trial: { enabled: boolean; days: number } };

/** Public pricing page. Prices come from the server's plan configuration; subscribing happens after sign-in. */
export default function Pricing() {
  const [data, setData] = useState<Resp | null>(null);
  const [error, setError] = useState("");
  const [cycle, setCycle] = useState<Cycle>("monthly");
  useEffect(() => { fetch("/api/billing/plans").then(r => r.ok ? r.json() : Promise.reject(new Error("Couldn’t load plans"))).then(setData).catch(e => setError(e.message)); }, []);
  return <div className="min-h-screen">
    <header className="mx-auto flex max-w-6xl items-center justify-between p-4 sm:p-6">
      <Link href="/" className="flex items-center gap-2.5"><span className="grid h-9 w-9 place-items-center overflow-hidden rounded-xl bg-white p-0.5 ring-1 ring-line"><Image src="/logo-mark.png" alt="" width={64} height={64} className="h-full w-full object-contain" /></span><span className="font-semibold">Work Pulse Analyzer</span></Link>
      <div className="flex items-center gap-2"><ThemeToggle /><Link href="/" className="btn btn-outline">Sign in</Link></div>
    </header>
    <main className="mx-auto max-w-6xl space-y-10 px-4 pb-16 sm:px-6">
      <div className="mx-auto max-w-2xl pt-6 text-center">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Simple pricing for your whole company</h1>
        <p className="mt-3 text-muted">One subscription per company covers every employee up to your plan’s limit. Monthly or yearly, renewed automatically, cancel any time.{data?.trial.enabled && ` Try any plan free for ${data.trial.days} days.`}</p>
      </div>
      <div className="flex justify-center"><CycleToggle value={cycle} onChange={setCycle} /></div>
      {error ? <p className="text-center text-sm text-rose-600">{error}</p> : !data ? <Loading /> :
        <PricingCards plans={data.plans} cycle={cycle} action={() => <Link href="/" className="btn btn-primary w-full">{data.trial.enabled ? "Start free trial" : "Get started"}</Link>} />}
      <div className="mx-auto grid max-w-4xl gap-4 text-sm sm:grid-cols-3">
        {[["lock", "Secure payments", "Cards, UPI AutoPay and e-mandates through Razorpay. We never store card or bank details."],
          ["event_repeat", "Automatic renewal", "You authorize once; renewals are charged automatically with email receipts from Razorpay."],
          ["swap_vert", "Change any time", "Upgrade, downgrade or cancel from your billing page. Your data is always kept."]].map(([i, t, b]) =>
          <div key={t} className="card p-5"><Icon name={i} className="text-brand-fg" /><p className="mt-2 font-medium">{t}</p><p className="mt-1 text-muted">{b}</p></div>)}
      </div>
      <p className="text-center text-xs text-subtle">Prices in INR. Taxes as applicable. The company’s Super Admin subscribes from Admin console → Subscription &amp; Billing.</p>
    </main>
  </div>;
}
