"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Icon } from "@/components/ui/Icon";
import { Alert, Card, Empty, ErrorBox, Field, Modal, PageHeader, StatCard, StatusBadge } from "@/components/ui/ui";
import { PageSkeleton, confirmDialog, toast } from "@/components/ui/feedback";
import { Meter, TableWrap } from "@/components/admin/kit";
import type { BillingResp } from "@/components/billing/types";
import { fmtDay, inrPaise } from "@/lib/billing/checkout";
import { fmtDT } from "@/lib/format";
import { api, useApi } from "@/lib/useApi";

const ACTION_LABEL: Record<string, string> = {
  subscription_created: "Checkout started", checkout_verified: "Checkout verified", checkout_signature_invalid: "Checkout verification failed", status_change: "Status changed",
  upgrade: "Upgraded", downgrade: "Downgraded", cycle_change: "Billing cycle changed", upgrade_scheduled: "Upgrade scheduled", downgrade_scheduled: "Downgrade scheduled",
  cycle_change_scheduled: "Cycle change scheduled", scheduled_change_cancelled: "Scheduled change cancelled", plan_change_applied: "Plan change applied",
  cancel_scheduled: "Cancellation scheduled", cancelled: "Cancelled", resumed: "Resumed", subscription_replaced: "Subscription replaced"
};

export default function Billing() {
  const sp = useSearchParams();
  const welcome = sp.get("welcome") === "1";
  const r = useApi<BillingResp>("/api/billing/subscription", { refreshMs: welcome ? 5000 : undefined });
  const [busy, setBusy] = useState("");
  const [cancelOpen, setCancelOpen] = useState(false);
  const synced = useRef(false);
  // Right after checkout the webhook may lag: ask the server to re-read the subscription from Razorpay once.
  useEffect(() => {
    if (!welcome || synced.current || !r.data) return;
    synced.current = true;
    if (["none", "created"].includes(r.data.billing.subscriptionStatus) || r.data.billing.pendingSubscriptionId) void api.post("/api/billing/sync", {}).then(() => r.reload()).catch(() => {});
  }, [welcome, r]);

  if (!r.data) return r.error ? <ErrorBox {...r.error} /> : <PageSkeleton cards={4} />;
  const d = r.data, b = d.billing, a = d.access;
  const status = a.effectiveStatus;
  const live = ["trialing", "authenticated", "active", "pending", "paused"].includes(b.subscriptionStatus);
  const trialDaysLeft = b.trialEndsAt ? Math.max(0, Math.ceil((b.trialEndsAt - Date.now()) / 86_400_000)) : null;
  const run = async (key: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(key);
    try { await fn(); toast.success(ok); await r.reload(); } catch (e) { toast.error("Something went wrong", e instanceof Error ? e.message : undefined); } finally { setBusy(""); }
  };

  return <div className="space-y-6">
    <PageHeader title="Subscription & Billing" subtitle={`${b.companyName || "Your company"} · one subscription for all employees, billed through Razorpay.`}
      actions={<>
        <button className="btn btn-outline" disabled={!!busy} onClick={() => void run("sync", () => api.post("/api/billing/sync", {}), "Status refreshed from Razorpay")}><Icon name="sync" size={18} className={busy === "sync" ? "animate-spin" : ""} />Refresh status</button>
        <Link href="/admin/billing/plans" className="btn btn-primary"><Icon name="workspace_premium" size={18} />{live ? "Change plan" : "View plans"}</Link>
      </>} />

    {!d.configured && <Alert tone="amber">Razorpay keys aren’t configured on the server, so checkout and plan changes are unavailable.</Alert>}
    {d.testMode && <Alert tone="blue">Razorpay is in <b>test mode</b>. No real money is charged.</Alert>}
    {!d.canManage && <Alert tone="blue">You can view billing. Only a Super Admin (or someone with “Manage subscription”) can subscribe, change or cancel.</Alert>}
    <StatusAlerts d={d} trialDaysLeft={trialDaysLeft} busy={busy} run={run} />

    {b.subscriptionStatus === "none" && !b.pendingSubscriptionId ? <Card><Empty icon="workspace_premium" title="No subscription yet">
      Pick a plan to activate your CRM for the whole company.{d.trial.eligible && d.freePlan.isActive && ` Or start the free plan: ${d.freePlan.days} days, ₹0, no payment details.`}
      <div className="mt-4"><Link href="/admin/billing/plans" className="btn btn-primary">See plans</Link></div>
    </Empty></Card> : <>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon="workspace_premium" label="Current plan" value={b.subscriptionStatus === "free_trial" ? d.freePlan.name : d.plan?.name || "—"} sub={b.subscriptionStatus === "free_trial" ? `₹0 · ends ${fmtDay(b.trialEndsAt)}` : b.planAmount ? `${inrPaise(b.planAmount)} / ${b.billingCycle === "yearly" ? "year" : "month"}` : undefined} tone="violet" />
        <StatCard icon="verified" label="Status" value={<StatusBadge status={status} />} sub={a.reason} tone={a.allowed ? "green" : "rose"} />
        <div className="card p-5">
          <div className="flex items-start justify-between gap-3"><p className="text-sm text-muted">Employee usage</p><span className="grid h-9 w-9 place-items-center rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-300"><Icon name="group" size={20} /></span></div>
          <p className="mt-2 text-2xl font-semibold tracking-tight">{d.seatsUsed}{b.employeeLimit !== null && <span className="text-base font-normal text-muted"> / {b.employeeLimit}</span>}</p>
          {b.employeeLimit !== null && <div className="mt-2"><Meter value={d.seatsUsed} max={b.employeeLimit} label={d.seatsUsed >= b.employeeLimit ? "Limit reached" : `${b.employeeLimit - d.seatsUsed} seat${b.employeeLimit - d.seatsUsed === 1 ? "" : "s"} left`} /></div>}
        </div>
        <StatCard icon="event_repeat" label="Billing" value={b.billingCycle ? (b.billingCycle === "yearly" ? "Yearly" : "Monthly") : "—"} sub={b.nextChargeAt && !b.cancelAtCycleEnd && live ? `Next charge ${fmtDay(b.nextChargeAt)}` : undefined} tone="amber" />
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <Card title="Subscription details" icon="receipt_long" className="xl:col-span-2">
          <dl className="grid gap-4 sm:grid-cols-3">
            <Field label="Next billing date" value={live && !b.cancelAtCycleEnd ? fmtDay(b.nextChargeAt) : "—"} />
            <Field label="Subscription start" value={fmtDay(b.startAt || d.currentSubscription?.createdAt)} />
            <Field label="Subscription end / paid through" value={b.cancelAtCycleEnd || status === "cancelled" || status === "expired" ? fmtDay(b.currentPeriodEnd) : "Renews automatically"} />
            <Field label="Current period" value={b.currentPeriodStart ? `${fmtDay(b.currentPeriodStart)} – ${fmtDay(b.currentPeriodEnd)}` : "—"} />
            <Field label="Trial ends" value={b.trialEndsAt ? `${fmtDay(b.trialEndsAt)}${trialDaysLeft !== null && b.subscriptionStatus === "trialing" ? ` (${trialDaysLeft} day${trialDaysLeft === 1 ? "" : "s"} left)` : ""}` : "—"} />
            <Field label="Employee limit" value={b.employeeLimit ?? "—"} />
            <Field label="Razorpay subscription" value={b.razorpaySubscriptionId ? <span className="break-all font-mono text-xs">{b.razorpaySubscriptionId}</span> : "—"} />
            <Field label="Razorpay customer" value={b.razorpayCustomerId ? <span className="break-all font-mono text-xs">{b.razorpayCustomerId}</span> : "—"} />
            <Field label="Access" value={a.allowed ? (a.accessUntil ? `Until ${fmtDay(a.accessUntil)}${status === "active" ? ", then renews" : ""}` : "Full") : "Restricted"} />
          </dl>
        </Card>
        <Card title="Manage" icon="tune">
          <div className="space-y-2">
            <Link href="/admin/billing/plans" className="btn btn-outline w-full justify-start"><Icon name="swap_vert" size={18} />Upgrade or downgrade</Link>
            {b.pendingChange && d.canManage && <button className="btn btn-outline w-full justify-start" disabled={!!busy} onClick={async () => { if (await confirmDialog({ title: "Cancel the scheduled plan change?", body: "You'll stay on your current plan.", confirmLabel: "Cancel change" })) void run("unchange", () => api.del("/api/billing/change"), "Scheduled change cancelled"); }}><Icon name="event_busy" size={18} />Cancel scheduled change</button>}
            {b.subscriptionStatus === "paused" && d.canManage && <button className="btn btn-primary w-full justify-start" disabled={!!busy} onClick={() => void run("resume", () => api.post("/api/billing/resume", {}), "Subscription resumed")}><Icon name="play_arrow" size={18} />Resume subscription</button>}
            {live && b.subscriptionStatus !== "paused" && !b.cancelAtCycleEnd && d.canManage && <button className="btn btn-outline w-full justify-start text-rose-600 dark:text-rose-400" onClick={() => setCancelOpen(true)}><Icon name="cancel" size={18} />Cancel subscription</button>}
            {!live && <Link href="/admin/billing/plans" className="btn btn-primary w-full justify-start"><Icon name="restart_alt" size={18} />Subscribe again</Link>}
          </div>
          <p className="mt-4 text-xs text-subtle">Cancelling never deletes your company, employees or history. Card and bank details are handled by Razorpay and never stored here.</p>
        </Card>
      </div>
    </>}

    <Card title="Payment history" icon="payments" bodyClass="p-0">
      {!d.payments.length ? <Empty icon="payments" title="No payments yet">Charges appear here once Razorpay confirms them.</Empty> :
        <TableWrap><table className="table"><thead><tr><th>Date</th><th>Amount</th><th>Status</th><th>Method</th><th>Payment ID</th><th>Invoice</th></tr></thead>
          <tbody>{d.payments.map(p => <tr key={p.id}>
            <td className="whitespace-nowrap">{fmtDT(p.paymentDate)}</td><td className="font-medium">{inrPaise(p.amount)}</td>
            <td><StatusBadge status={p.status} />{p.errorDescription && <p className="mt-1 max-w-64 text-xs text-rose-600 dark:text-rose-400">{p.errorDescription}</p>}</td>
            <td className="capitalize">{p.method || "—"}</td><td className="font-mono text-xs">{p.razorpayPaymentId}</td><td className="font-mono text-xs">{p.invoiceId || "—"}</td>
          </tr>)}</tbody></table></TableWrap>}
    </Card>

    <Card title="Billing activity" icon="history" bodyClass="p-0">
      {!d.audit.length ? <Empty icon="history" title="No activity yet" /> :
        <TableWrap><table className="table"><thead><tr><th>Time</th><th>Action</th><th>Plan</th><th>By</th></tr></thead>
          <tbody>{d.audit.map(x => <tr key={x.id}>
            <td className="whitespace-nowrap text-xs">{fmtDT(x.timestamp)}</td>
            <td>{ACTION_LABEL[x.action] || x.action}{x.action === "status_change" && <span className="ml-1 text-xs text-muted">{String(x.details.from ?? "—")} → {String(x.details.to ?? "—")}</span>}</td>
            <td className="text-xs">{x.previousPlan && x.newPlan && x.previousPlan !== x.newPlan ? `${x.previousPlan} → ${x.newPlan}` : x.newPlan || x.previousPlan || "—"}</td>
            <td className="text-xs text-muted">{x.performedBy.startsWith("webhook:") ? "Razorpay" : x.performedBy.includes(":") ? x.performedBy.split(":")[0] : "Admin"}</td>
          </tr>)}</tbody></table></TableWrap>}
    </Card>

    {cancelOpen && <CancelModal d={d} onClose={() => setCancelOpen(false)} onDone={() => { setCancelOpen(false); void r.reload(); }} />}
  </div>;
}

function StatusAlerts({ d, trialDaysLeft, busy, run }: { d: BillingResp; trialDaysLeft: number | null; busy: string; run: (k: string, fn: () => Promise<unknown>, ok: string) => Promise<void> }) {
  const b = d.billing, a = d.access;
  const out: React.ReactNode[] = [];
  if (d.pendingSubscription && d.pendingSubscription.status === "created") out.push(<Alert key="created" tone="blue" action={<Link href="/admin/billing/plans" className="btn btn-sm btn-primary">Complete</Link>}>
    A checkout for the <b>{d.pendingSubscription.planId}</b> plan was started but not authorized yet. Nothing has been charged. Open Plans and choose it again to finish.</Alert>);
  if (b.subscriptionStatus === "free_trial") out.push(a.allowed
    ? <Alert key="free" tone="blue" action={d.canManage && <Link href="/admin/billing/plans" className="btn btn-sm btn-primary">Choose a paid plan</Link>}>Free plan: <b>{trialDaysLeft} day{trialDaysLeft === 1 ? "" : "s"} left</b> (until <b>{fmtDay(b.trialEndsAt)}</b>). Nothing will be charged automatically — buy a paid plan before then to keep access.</Alert>
    : <Alert key="free" tone="rose" action={d.canManage && <Link href="/admin/billing/plans" className="btn btn-sm btn-primary">Buy a plan</Link>}>Your free plan has ended. Your data is kept — buy a paid plan to restore access.</Alert>);
  if (b.subscriptionStatus === "trialing") out.push(<Alert key="trial" tone="blue">Free trial: <b>{trialDaysLeft} day{trialDaysLeft === 1 ? "" : "s"} left</b>. Your first charge of <b>{inrPaise(b.planAmount)}</b> happens automatically on <b>{fmtDay(b.trialEndsAt)}</b> through the payment method you authorized. Cancel before then to avoid it.</Alert>);
  if (b.subscriptionStatus === "pending") out.push(<Alert key="pending" tone="amber" action={<button className="btn btn-sm btn-outline" disabled={!!busy} onClick={() => void run("sync", () => api.post("/api/billing/sync", {}), "Status refreshed")}>Check again</button>}>
    <b>Payment failed.</b> Razorpay will retry the charge automatically. To recover: make sure the card is valid and has funds, or that your UPI AutoPay / e-mandate is still active in your bank or UPI app. {a.accessUntil && <>Access continues until <b>{fmtDay(a.accessUntil)}</b>.</>} If retries keep failing, the subscription is halted and you can start a new one here.</Alert>);
  if (b.subscriptionStatus === "halted") out.push(<Alert key="halted" tone="rose" action={<Link href="/admin/billing/plans" className="btn btn-sm btn-primary">Start new subscription</Link>}>
    <b>Subscription halted</b> after repeated payment failures. Paid features are restricted but all data is kept. Start a new subscription with a working payment method; the halted one is cancelled automatically once the new one is authorized.</Alert>);
  if (b.subscriptionStatus === "cancelled") out.push(<Alert key="cancelled" tone={a.allowed ? "amber" : "rose"} action={<Link href="/admin/billing/plans" className="btn btn-sm btn-primary">Subscribe again</Link>}>
    {a.allowed ? <>Subscription cancelled. You keep access until <b>{fmtDay(b.currentPeriodEnd)}</b>.</> : <>Your subscription has ended. Your data is kept; subscribe again to restore access.</>}</Alert>);
  if (b.cancelAtCycleEnd && b.subscriptionStatus === "active") out.push(<Alert key="cae" tone="amber">Cancellation scheduled: your subscription won’t renew and ends on <b>{fmtDay(b.currentPeriodEnd)}</b>.</Alert>);
  if (b.subscriptionStatus === "paused") out.push(<Alert key="paused" tone="amber">Subscription paused. {a.allowed ? "" : "Paid features are restricted until you resume."}</Alert>);
  if (["completed", "expired"].includes(b.subscriptionStatus)) out.push(<Alert key="ended" tone="rose" action={<Link href="/admin/billing/plans" className="btn btn-sm btn-primary">Subscribe</Link>}>Your subscription has ended. Your data is kept.</Alert>);
  if (b.pendingChange && d.pendingChangePlan) out.push(<Alert key="change" tone="blue">Scheduled: switch to <b>{d.pendingChangePlan.name}</b> ({b.pendingChange.billingCycle}) on <b>{fmtDay(b.pendingChange.effectiveAt)}</b>. Your current plan and limit apply until then.{d.seatsUsed > d.pendingChangePlan.employeeLimit && <> You have {d.seatsUsed} active employees; the new plan allows {d.pendingChangePlan.employeeLimit}.</>}</Alert>);
  if (b.employeeLimit !== null && d.seatsUsed > b.employeeLimit) out.push(<Alert key="over" tone="amber">You have {d.seatsUsed} active employees but your plan allows {b.employeeLimit}. Nobody was removed, but you can’t add or reactivate employees until you upgrade or deactivate some.</Alert>);
  return out.length ? <div className="space-y-3">{out}</div> : null;
}

function CancelModal({ d, onClose, onDone }: { d: BillingResp; onClose: () => void; onDone: () => void }) {
  const b = d.billing;
  const canCycleEnd = b.subscriptionStatus === "active";
  const [when, setWhen] = useState<"now" | "cycle_end">(canCycleEnd ? "cycle_end" : "now");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit() {
    if (when === "now" && !(await confirmDialog({ title: "Cancel immediately?", body: canCycleEnd ? "Razorpay cancels the subscription now and nothing more is charged. You keep access until the end of the period you already paid for. This can't be undone." : "The subscription is cancelled now and nothing more is charged.", confirmLabel: "Cancel now", tone: "danger" }))) return;
    setBusy(true);
    try {
      const res = await api.post("/api/billing/cancel", { when, ...(reason.trim() ? { reason: reason.trim() } : {}) });
      toast.success("Subscription cancelled", res.when === "cycle_end" ? `Access continues until ${fmtDay(res.accessUntil)}.` : "No further charges will be made.");
      onDone();
    } catch (e) { toast.error("Couldn’t cancel", e instanceof Error ? e.message : undefined); setBusy(false); }
  }
  return <Modal title="Cancel subscription" onClose={busy ? () => {} : onClose}>
    <fieldset className="space-y-2 text-sm">
      {canCycleEnd && <label className={`flex items-start gap-2 rounded-lg border p-3 ${when === "cycle_end" ? "border-brand" : "border-line"}`}>
        <input type="radio" name="cw" className="mt-0.5" checked={when === "cycle_end"} onChange={() => setWhen("cycle_end")} />
        <span><b>At the end of the billing cycle</b> (recommended). No more charges; you keep full access until <b>{fmtDay(b.currentPeriodEnd)}</b>.</span>
      </label>}
      <label className={`flex items-start gap-2 rounded-lg border p-3 ${when === "now" ? "border-brand" : "border-line"}`}>
        <input type="radio" name="cw" className="mt-0.5" checked={when === "now"} onChange={() => setWhen("now")} />
        <span><b>Immediately.</b> {b.subscriptionStatus === "trialing" ? "Your trial ends now and you won’t be charged." : "The subscription ends in Razorpay now and can’t be resumed; you keep access only until the end of the period already paid for. Refunds aren’t issued automatically."}</span>
      </label>
    </fieldset>
    <label className="label mt-4" htmlFor="cancel-reason">Reason (optional)</label>
    <textarea id="cancel-reason" className="input min-h-16" maxLength={500} value={reason} onChange={e => setReason(e.target.value)} placeholder="Tell us why you’re leaving" />
    <p className="mt-3 text-xs text-subtle">Your company, employees and history are kept. You can subscribe again at any time.</p>
    <div className="mt-5 flex justify-end gap-2">
      <button className="btn btn-outline" onClick={onClose} disabled={busy}>Keep subscription</button>
      <button className="btn btn-danger" onClick={() => void submit()} disabled={busy}>{busy ? "Cancelling…" : "Confirm cancellation"}</button>
    </div>
  </Modal>;
}
