"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/ui/Icon";
import { Alert, ErrorBox, Modal, PageHeader } from "@/components/ui/ui";
import { PageSkeleton, confirmDialog, toast } from "@/components/ui/feedback";
import { type Cycle, CycleToggle, type PublicPlan, PricingCards } from "@/components/billing/PricingCards";
import type { BillingResp } from "@/components/billing/types";
import { type CheckoutInfo, fmtDay, inr, openSubscriptionCheckout } from "@/lib/billing/checkout";
import { ApiError } from "@/lib/monitoring/client";
import { api, useApi } from "@/lib/useApi";

const LIVE = ["trialing", "authenticated", "active", "pending", "paused"];

export default function Plans() {
  const r = useApi<BillingResp>("/api/billing/subscription");
  const [cycle, setCycle] = useState<Cycle | null>(null);
  const [pick, setPick] = useState<PublicPlan | null>(null);
  if (!r.data) return r.error ? <ErrorBox {...r.error} /> : <PageSkeleton cards={3} />;
  const d = r.data, b = d.billing;
  const c: Cycle = cycle || (b.billingCycle as Cycle) || "monthly";
  const live = LIVE.includes(b.subscriptionStatus);
  const canChange = live && b.subscriptionStatus === "active" && !b.cancelAtCycleEnd;
  const current = d.plans.find(p => p.planId === b.planId);

  const action = (p: PublicPlan) => {
    const isCurrent = b.planId === p.planId && b.billingCycle === c && live;
    if (!d.canManage) return <button className="btn btn-outline w-full" disabled>Only a Super Admin can change billing</button>;
    if (isCurrent) return <button className="btn btn-outline w-full" disabled><Icon name="check" size={18} />Your plan</button>;
    if (live && !canChange) return <button className="btn btn-outline w-full" disabled title="Plans can be changed on an active subscription">{b.subscriptionStatus === "trialing" ? "Available after the trial" : "Not available now"}</button>;
    const tooSmall = d.seatsUsed > p.employeeLimit;
    const label = !live ? (b.subscriptionStatus === "free_trial" ? "Upgrade — pay now" : "Buy now") : current && p.employeeLimit > current.employeeLimit ? "Upgrade" : current && p.employeeLimit < current.employeeLimit ? "Downgrade" : "Switch";
    return <button className={`btn w-full ${p.planId === "growth" ? "btn-primary" : "btn-outline"}`} disabled={!live && tooSmall} title={!live && tooSmall ? `You have ${d.seatsUsed} active employees` : undefined} onClick={() => setPick(p)}>{label}</button>;
  };

  return <div className="space-y-8">
    <PageHeader title="Plans & pricing" subtitle="One subscription covers your whole company. Prices in INR; taxes as applicable." actions={<Link href="/admin/billing" className="btn btn-outline"><Icon name="arrow_back" size={18} />Back to billing</Link>} />
    {!d.configured && <Alert tone="amber">Payments aren’t configured on the server yet (Razorpay keys missing). You can browse plans, but checkout won’t open.</Alert>}
    {d.testMode && <Alert tone="blue">Razorpay <b>test mode</b>: no real money moves. Use Razorpay’s test cards / UPI IDs.</Alert>}
    {live && !canChange && <Alert tone="blue">{b.subscriptionStatus === "trialing" ? "You’re on a free trial. To pick a different plan now, cancel the trial from Billing and subscribe to the plan you want." : b.cancelAtCycleEnd ? "Your subscription is set to cancel at the end of this cycle. You can subscribe again after it ends." : "Plan changes are available while the subscription is active."}</Alert>}
    <div className="flex flex-col items-center gap-3 text-center">
      <CycleToggle value={c} onChange={setCycle} />
      <p className="text-sm text-muted">You have <b>{d.seatsUsed}</b> active employee{d.seatsUsed === 1 ? "" : "s"} (Super Admin accounts don’t count).</p>
    </div>
    <PricingCards plans={d.plans.filter(p => p.isActive || p.planId === b.planId)} cycle={c} current={{ planId: live || b.subscriptionStatus === "free_trial" ? b.planId : null, cycle: b.billingCycle }} action={action}
      free={d.freePlan.isActive && !live ? d.freePlan : null} freeAction={<FreeButton d={d} onDone={() => void r.reload()} />} />
    <p className="text-center text-xs text-subtle">Recurring payments are processed by Razorpay (cards, UPI AutoPay, e-mandate). We never see or store card numbers, CVV, UPI PINs or bank credentials. Cancel any time from Billing.</p>
    {pick && (live ? <ChangeModal d={d} plan={pick} cycle={c} onClose={() => setPick(null)} onDone={() => { setPick(null); void r.reload(); }} />
      : <SubscribeModal d={d} plan={pick} cycle={c} onClose={() => setPick(null)} />)}
  </div>;
}

function SubscribeModal({ d, plan, cycle, onClose }: { d: BillingResp; plan: PublicPlan; cycle: Cycle; onClose: () => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState<"" | "create" | "checkout" | "verify">("");
  const [error, setError] = useState("");
  const price = cycle === "yearly" ? plan.yearlyPrice : plan.monthlyPrice;
  const paidThrough = d.billing.subscriptionStatus === "cancelled" && d.billing.currentPeriodEnd && d.billing.currentPeriodEnd > Date.now() ? d.billing.currentPeriodEnd : null;
  const firstCharge = paidThrough;

  async function start() {
    setError(""); setBusy("create");
    try {
      const info = await api.post("/api/billing/subscription", { planId: plan.planId, billingCycle: cycle }) as CheckoutInfo;
      setBusy("checkout");
      const res = await openSubscriptionCheckout(info);
      if (res.type === "dismissed") { toast.info("Checkout closed", "Nothing was charged. You can try again any time."); setBusy(""); return; }
      if (res.type === "failed") { setError(`${res.message} You can retry with another payment method.`); setBusy(""); return; }
      setBusy("verify");
      const v = await api.post("/api/billing/verify", res.response);
      toast.success("Payment received", v.subscriptionStatus === "active" ? "Your subscription is active." : "We’re confirming it with Razorpay; this page will update shortly.");
      router.push("/admin/billing?welcome=1");
    } catch (e) { setError(e instanceof Error ? e.message : "Couldn’t start checkout"); setBusy(""); }
  }

  return <Modal title={`Subscribe to ${plan.name}`} onClose={busy ? () => {} : onClose}>
    <dl className="grid grid-cols-2 gap-3 text-sm">
      <div><dt className="text-xs text-subtle">Plan</dt><dd className="font-medium">{plan.name} · up to {plan.employeeLimit} employees</dd></div>
      <div><dt className="text-xs text-subtle">Price</dt><dd className="font-medium">{inr(price)} / {cycle === "yearly" ? "year" : "month"}</dd></div>
      <div><dt className="text-xs text-subtle">Billing</dt><dd>Automatic, every {cycle === "yearly" ? "year" : "month"}</dd></div>
      <div><dt className="text-xs text-subtle">First charge</dt><dd className="font-medium">{firstCharge ? fmtDay(firstCharge) : "Today, at checkout"}</dd></div>
    </dl>
    {d.billing.subscriptionStatus === "free_trial" && <p className="mt-4 text-xs text-subtle">Your free plan ends as soon as this paid plan starts.</p>}
    <div className="mt-4 rounded-lg bg-surface-2 p-3 text-xs leading-relaxed text-muted">
      By continuing you authorize <b>{inr(price)}</b> to be charged {firstCharge ? `on ${fmtDay(firstCharge)}` : "now"} and then every {cycle === "yearly" ? "year" : "month"} until you cancel, through Razorpay (card, UPI AutoPay or e-mandate). Your bank may show a small temporary authorization amount, which is refunded. You can cancel any time from Billing; paid time is kept until the end of the period.
      {paidThrough && <> Your current paid period runs until {fmtDay(paidThrough)}, so the new subscription starts then.</>}
    </div>
    {error && <div className="mt-3"><Alert tone="rose">{error}</Alert></div>}
    <div className="mt-5 flex justify-end gap-2">
      <button className="btn btn-outline" onClick={onClose} disabled={!!busy}>Cancel</button>
      <button className="btn btn-primary" onClick={() => void start()} disabled={!!busy || !d.configured}>
        {busy ? <Icon name="progress_activity" size={18} className="animate-spin" /> : <Icon name="lock" size={18} />}
        {busy === "create" ? "Preparing…" : busy === "checkout" ? "Waiting for Razorpay…" : busy === "verify" ? "Verifying…" : `Pay ${inr(price)} now`}
      </button>
    </div>
  </Modal>;
}

function ChangeModal({ d, plan, cycle, onClose, onDone }: { d: BillingResp; plan: PublicPlan; cycle: Cycle; onClose: () => void; onDone: () => void }) {
  const current = d.plans.find(p => p.planId === d.billing.planId)!;
  const overLimit = d.seatsUsed > plan.employeeLimit;
  const [when, setWhen] = useState<"now" | "cycle_end">(overLimit || plan.employeeLimit < current.employeeLimit ? "cycle_end" : "now");
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const price = cycle === "yearly" ? plan.yearlyPrice : plan.monthlyPrice;
  const direction = plan.employeeLimit > current.employeeLimit ? "Upgrade" : plan.employeeLimit < current.employeeLimit ? "Downgrade" : "Switch";

  async function submit() {
    setBusy(true); setError("");
    try {
      const res = await api.post("/api/billing/change", { planId: plan.planId, billingCycle: cycle, when, ...(overLimit ? { acknowledgeOverLimit: ack } : {}) });
      toast.success(when === "now" ? "Plan changed" : "Change scheduled", res.warning || (when === "now" ? `You’re now on ${plan.name}.` : `You’ll move to ${plan.name} at the next renewal.`));
      onDone();
    } catch (e) {
      setError(e instanceof ApiError && e.code === "OVER_LIMIT_ACK_REQUIRED" ? "Please confirm the employee-limit warning below." : e instanceof Error ? e.message : "Couldn’t change the plan");
    } finally { setBusy(false); }
  }

  return <Modal title={`${direction} to ${plan.name}`} onClose={busy ? () => {} : onClose}>
    <div className="flex items-center gap-3 text-sm">
      <div className="flex-1 rounded-lg border border-line p-3"><p className="text-xs text-subtle">Current</p><p className="font-medium">{current.name} · {d.billing.billingCycle}</p><p className="text-xs text-muted">Up to {current.employeeLimit} employees</p></div>
      <Icon name="arrow_forward" className="text-subtle" />
      <div className="flex-1 rounded-lg border border-brand p-3"><p className="text-xs text-subtle">New</p><p className="font-medium">{plan.name} · {cycle}</p><p className="text-xs text-muted">{inr(price)} / {cycle === "yearly" ? "year" : "month"} · up to {plan.employeeLimit}</p></div>
    </div>
    <fieldset className="mt-4 space-y-2 text-sm">
      <legend className="label">When should it apply?</legend>
      <label className={`flex items-start gap-2 rounded-lg border p-3 ${overLimit ? "opacity-50" : ""} ${when === "now" ? "border-brand" : "border-line"}`}>
        <input type="radio" name="when" className="mt-0.5" checked={when === "now"} onChange={() => setWhen("now")} disabled={overLimit || busy} />
        <span><b>Now.</b> The new plan and employee limit apply immediately. Any charge for the change is calculated by Razorpay and shown on its invoice; this app doesn’t add proration of its own.{overLimit && <span className="block text-rose-600 dark:text-rose-400">Not possible: you have {d.seatsUsed} active employees and this plan allows {plan.employeeLimit}.</span>}</span>
      </label>
      <label className={`flex items-start gap-2 rounded-lg border p-3 ${when === "cycle_end" ? "border-brand" : "border-line"}`}>
        <input type="radio" name="when" className="mt-0.5" checked={when === "cycle_end"} onChange={() => setWhen("cycle_end")} disabled={busy} />
        <span><b>At the next renewal{d.billing.currentPeriodEnd ? ` (${fmtDay(d.billing.currentPeriodEnd)})` : ""}.</b> You keep your current plan and limit until then; from that renewal you are charged {inr(price)} per {cycle === "yearly" ? "year" : "month"}.</span>
      </label>
    </fieldset>
    {overLimit && when === "cycle_end" && <label className="mt-3 flex items-start gap-2 rounded-lg bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-200">
      <input type="checkbox" className="mt-0.5" checked={ack} onChange={e => setAck(e.target.checked)} />
      <span>I understand I have {d.seatsUsed} active employees and {plan.name} allows {plan.employeeLimit}. Nobody is removed, but after the change I can’t add or reactivate employees until I’m under the limit.</span>
    </label>}
    {error && <div className="mt-3"><Alert tone="rose">{error}</Alert></div>}
    <div className="mt-5 flex justify-end gap-2">
      <button className="btn btn-outline" onClick={onClose} disabled={busy}>Cancel</button>
      <button className="btn btn-primary" onClick={() => void submit()} disabled={busy || (overLimit && when === "cycle_end" && !ack)}>{busy ? "Saving…" : when === "now" ? `${direction} now` : "Schedule change"}</button>
    </div>
  </Modal>;
}

/** Starts the ₹0 plan: no payment, no Razorpay; once per company. */
function FreeButton({ d, onDone }: { d: BillingResp; onDone: () => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const b = d.billing;
  if (b.subscriptionStatus === "free_trial") return <button className="btn btn-outline w-full" disabled><Icon name="check" size={18} />Active until {fmtDay(b.trialEndsAt)}</button>;
  if (!d.canManage) return <button className="btn btn-outline w-full" disabled>Only a Super Admin can change billing</button>;
  if (!d.trial.eligible) return <button className="btn btn-outline w-full" disabled title={d.trial.reason || undefined}>{b.trialUsed ? "Free plan already used" : "Not available"}</button>;
  async function start() {
    if (!(await confirmDialog({ title: `Start the free ${d.freePlan.days}-day plan?`, body: `All features for up to ${d.freePlan.employeeLimit} employees until ${fmtDay(Date.now() + d.freePlan.days * 86_400_000)}. No payment details are needed and nothing is charged. The free plan can be used only once.`, confirmLabel: "Start free plan" }))) return;
    setBusy(true);
    try { await api.post("/api/billing/free-trial", {}); toast.success("Free plan started", `Enjoy ${d.freePlan.days} days of Work Pulse Analyzer.`); onDone(); router.push("/admin/billing?welcome=1"); }
    catch (e) { toast.error("Couldn’t start the free plan", e instanceof Error ? e.message : undefined); setBusy(false); }
  }
  return <button className="btn btn-accent w-full" disabled={busy || d.seatsUsed > d.freePlan.employeeLimit} onClick={() => void start()}>{busy ? "Starting…" : "Start free plan"}</button>;
}
