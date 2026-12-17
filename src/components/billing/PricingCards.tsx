"use client";
import { Icon } from "@/components/ui/Icon";
import { inr } from "@/lib/billing/checkout";

export type PublicPlan = { planId: string; name: string; description: string; monthlyPrice: number; yearlyPrice: number; employeeLimit: number; features: string[]; isActive: boolean };
export type Cycle = "monthly" | "yearly";
/** The ₹0 plan: a one-time free period, no payment details. */
export type FreePlan = PublicPlan & { days: number };

export function CycleToggle({ value, onChange }: { value: Cycle; onChange: (c: Cycle) => void }) {
  return <div className="inline-flex rounded-full border border-line bg-surface p-1" role="radiogroup" aria-label="Billing cycle">
    {(["monthly", "yearly"] as const).map(c => <button key={c} role="radio" aria-checked={value === c} onClick={() => onChange(c)}
      className={`rounded-full px-4 py-1.5 text-sm font-medium transition ${value === c ? "bg-brand text-white shadow-sm" : "text-muted hover:text-fg"}`}>
      {c === "monthly" ? "Monthly" : "Yearly"}{c === "yearly" && <span className={`ml-1.5 text-xs ${value === c ? "text-white/80" : "text-emerald-600 dark:text-emerald-400"}`}>save more</span>}
    </button>)}
  </div>;
}

/** Plan cards (the ₹0 free plan first when given). `action` renders each card's button (subscribe / upgrade / current…). */
export function PricingCards({ plans, cycle, highlight = "growth", current, action, free, freeAction }: { plans: PublicPlan[]; cycle: Cycle; highlight?: string; current?: { planId: string | null; cycle: string | null }; action: (p: PublicPlan) => React.ReactNode; free?: FreePlan | null; freeAction?: React.ReactNode }) {
  const showFree = !!free?.isActive;
  return <div className={`grid gap-5 md:grid-cols-2 ${showFree ? "xl:grid-cols-4" : "xl:grid-cols-3"}`}>
    {showFree && free && <div className={`card relative flex flex-col p-6 ${current?.planId === free.planId ? "ring-2 ring-emerald-500" : ""}`}>
      <span className="absolute -top-3 left-6 rounded-full bg-accent px-3 py-0.5 text-xs font-semibold text-white">{free.days} days free</span>
      {current?.planId === free.planId && <span className="absolute -top-3 right-6 rounded-full bg-emerald-600 px-3 py-0.5 text-xs font-semibold text-white">Current plan</span>}
      <h3 className="text-lg font-semibold">{free.name}</h3>
      <p className="mt-1 min-h-10 text-sm text-muted">{free.description.replace("7 days", `${free.days} days`)}</p>
      <p className="mt-4 flex items-baseline gap-1"><span className="text-4xl font-bold tracking-tight">{inr(0)}</span><span className="text-sm text-muted">for {free.days} days</span></p>
      <p className="mt-1 h-5 text-xs text-subtle">One time per company · no auto-charge</p>
      <p className="mt-4 flex items-center gap-2 rounded-lg bg-surface-2 px-3 py-2 text-sm font-medium"><Icon name="group" size={18} className="text-brand-fg" />Up to {free.employeeLimit} employees</p>
      <ul className="mt-4 flex-1 space-y-2 text-sm">
        {free.features.map(f => <li key={f} className="flex items-start gap-2"><Icon name="check" size={18} className="mt-px text-emerald-600 dark:text-emerald-400" />{f.replace("7 days", `${free.days} days`)}</li>)}
      </ul>
      <div className="mt-6">{freeAction}</div>
    </div>}
    {plans.map(p => {
      const price = cycle === "yearly" ? p.yearlyPrice : p.monthlyPrice;
      const saving = p.monthlyPrice * 12 - p.yearlyPrice;
      const isCurrent = current?.planId === p.planId && current.cycle === cycle;
      const hl = p.planId === highlight;
      return <div key={p.planId} className={`card relative flex flex-col p-6 ${hl ? "ring-2 ring-brand" : ""}`}>
        {hl && <span className="absolute -top-3 left-6 rounded-full bg-brand px-3 py-0.5 text-xs font-semibold text-white">Most popular</span>}
        {isCurrent && <span className="absolute -top-3 right-6 rounded-full bg-emerald-600 px-3 py-0.5 text-xs font-semibold text-white">Current plan</span>}
        <h3 className="text-lg font-semibold">{p.name}</h3>
        <p className="mt-1 min-h-10 text-sm text-muted">{p.description}</p>
        <p className="mt-4 flex items-baseline gap-1"><span className="text-4xl font-bold tracking-tight">{inr(price)}</span><span className="text-sm text-muted">/{cycle === "yearly" ? "year" : "month"}</span></p>
        <p className="mt-1 h-5 text-xs text-subtle">{cycle === "yearly" ? (saving > 0 ? `${inr(saving)} less than 12 monthly payments` : "Billed once a year") : `${inr(p.yearlyPrice)} if billed yearly`}</p>
        <p className="mt-4 flex items-center gap-2 rounded-lg bg-surface-2 px-3 py-2 text-sm font-medium"><Icon name="group" size={18} className="text-brand-fg" />Up to {p.employeeLimit} employees</p>
        <ul className="mt-4 flex-1 space-y-2 text-sm">
          {p.features.map(f => <li key={f} className="flex items-start gap-2"><Icon name="check" size={18} className="mt-px text-emerald-600 dark:text-emerald-400" />{f}</li>)}
        </ul>
        <div className="mt-6">{action(p)}</div>
      </div>;
    })}
  </div>;
}
