"use client";
import { useMemo, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { Alert, Card, Empty, ErrorBox, Field, Modal, PageHeader, StatCard, StatusBadge } from "@/components/ui/ui";
import { PageSkeleton, Skeleton, confirmDialog, toast } from "@/components/ui/feedback";
import { HBars, SearchInput, TableWrap, Tabs, usePaged, Pagination } from "@/components/admin/kit";
import { useAdmin } from "@/components/admin/AdminShell";
import type { Access, AuditRow, BillingState, PaymentRow, SubRow } from "@/components/billing/types";
import { fmtDay, inr, inrPaise } from "@/lib/billing/checkout";
import { fmtDT } from "@/lib/format";
import { api, useApi } from "@/lib/useApi";

type CompanyRow = BillingState & { effectiveStatus: string; accessAllowed: boolean; mrr: number };
type Overview = {
  stats: { companies: number; active: number; trial: number; pending: number; halted: number; cancelled: number; expired: number; mrr: number; arr: number; failedEvents: number };
  distribution: { planId: string; name: string; monthly: number; yearly: number }[];
  companies: CompanyRow[]; payments: PaymentRow[];
};
type PlanCfg = { planId: string; name: string; description: string; monthlyPrice: number; yearlyPrice: number; employeeLimit: number; features: string[]; isActive: boolean; monthlyRazorpayPlanId: string | null; yearlyRazorpayPlanId: string | null };
type EventRow = { id: string; eventType: string; processingStatus: string; attempts: number; error: string | null; note: string | null; companyId: string | null; subscriptionId: string | null; paymentId: string | null; receivedAt: number | null; processedAt: number | null };
type TabId = "overview" | "companies" | "payments" | "plans" | "events" | "audit";

/** Platform-wide subscription console. Visible and usable only with the platformAdmin claim (checked by every API). */
export default function Platform() {
  const { me } = useAdmin();
  const [tab, setTab] = useState<TabId>("overview");
  const r = useApi<Overview>(me.platformAdmin ? "/api/platform/billing" : null);
  if (!me.platformAdmin) return <Card><Empty icon="lock" title="Platform admins only">This page is for the operator of the SaaS platform. Company billing is under Subscription &amp; Billing.</Empty></Card>;
  if (!r.data) return r.error ? <ErrorBox {...r.error} /> : <PageSkeleton />;
  const d = r.data;
  return <div className="space-y-6">
    <PageHeader title="Platform Admin · Subscriptions" subtitle="All companies, revenue, payments, plan configuration and webhook health." actions={<button className="btn btn-outline" onClick={() => void r.reload()}><Icon name="refresh" size={18} />Refresh</button>} />
    <Tabs value={tab} onChange={setTab} tabs={[
      { id: "overview", label: "Overview", icon: "monitoring" }, { id: "companies", label: "Companies", icon: "apartment" }, { id: "payments", label: "Payments", icon: "payments" },
      { id: "plans", label: "Plans", icon: "sell" }, { id: "events", label: "Webhook events", icon: "webhook", badge: d.stats.failedEvents }, { id: "audit", label: "Audit log", icon: "history" }
    ]} />
    {tab === "overview" && <OverviewTab d={d} />}
    {tab === "companies" && <Companies rows={d.companies} />}
    {tab === "payments" && <Payments rows={d.payments} />}
    {tab === "plans" && <Plans onSaved={() => void r.reload()} />}
    {tab === "events" && <Events />}
    {tab === "audit" && <Audit />}
  </div>;
}

function OverviewTab({ d }: { d: Overview }) {
  const s = d.stats;
  const dist = d.distribution.flatMap(p => [{ label: `${p.name} · monthly`, value: p.monthly }, { label: `${p.name} · yearly`, value: p.yearly }]);
  return <div className="space-y-6">
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <StatCard icon="apartment" label="Registered companies" value={s.companies} tone="slate" />
      <StatCard icon="verified" label="Active subscriptions" value={s.active} tone="green" />
      <StatCard icon="hourglass_top" label="On trial" value={s.trial} tone="blue" />
      <StatCard icon="currency_rupee" label="Monthly recurring revenue" value={inr(s.mrr)} sub={`ARR ${inr(s.arr)} · active + pending, yearly ÷ 12`} tone="violet" />
      <StatCard icon="warning" label="Pending payments" value={s.pending} tone="amber" />
      <StatCard icon="pause_circle" label="Halted" value={s.halted} tone="rose" />
      <StatCard icon="cancel" label="Cancelled" value={s.cancelled} sub={`${s.expired} expired / completed`} tone="slate" />
      <StatCard icon="webhook" label="Failed webhook events" value={s.failedEvents} tone={s.failedEvents ? "rose" : "green"} />
    </div>
    <Card title="Subscribers by plan" icon="bar_chart">{dist.some(x => x.value) ? <HBars rows={dist} format={v => String(Math.round(v))} ariaLabel="Subscribers by plan and cycle" /> : <Empty icon="bar_chart" title="No subscribers yet" />}</Card>
  </div>;
}

function Companies({ rows }: { rows: CompanyRow[] }) {
  const [q, setQ] = useState(""), [status, setStatus] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const list = useMemo(() => rows.filter(r => (!q || `${r.companyName} ${r.companyId} ${r.razorpaySubscriptionId || ""}`.toLowerCase().includes(q.toLowerCase())) && (!status || r.effectiveStatus === status)), [rows, q, status]);
  const pg = usePaged(list, 25);
  return <Card bodyClass="p-0" title="Companies" icon="apartment" actions={<>
    <SearchInput value={q} onChange={setQ} placeholder="Company, ID or subscription…" />
    <select className="input !w-auto !py-2" value={status} onChange={e => setStatus(e.target.value)} aria-label="Status"><option value="">All statuses</option>{["active", "trialing", "free_trial", "pending", "halted", "cancelled", "expired", "paused", "none", "created"].map(s => <option key={s} value={s}>{s}</option>)}</select>
  </>}>
    {!list.length ? <Empty icon="apartment" title="No companies match" /> : <TableWrap><table className="table">
      <thead><tr><th>Company</th><th>Plan</th><th>Status</th><th>Limit</th><th>MRR</th><th>Period end</th><th /></tr></thead>
      <tbody>{pg.rows.map(c => <tr key={c.companyId} className="cursor-pointer" onClick={() => setOpen(c.companyId)}>
        <td><span className="font-medium">{c.companyName || c.companyId}</span><span className="block font-mono text-xs text-subtle">{c.companyId}</span></td>
        <td className="capitalize">{c.planId ? `${c.planId} · ${c.billingCycle}` : "—"}</td><td><StatusBadge status={c.effectiveStatus} /></td>
        <td>{c.employeeLimit ?? "—"}</td><td>{c.mrr ? inr(Math.round(c.mrr)) : "—"}</td><td className="whitespace-nowrap">{fmtDay(c.currentPeriodEnd)}</td>
        <td><Icon name="chevron_right" size={18} className="text-subtle" /></td>
      </tr>)}</tbody></table></TableWrap>}
    <Pagination {...pg} label="companies" />
    {open && <CompanyModal id={open} onClose={() => setOpen(null)} />}
  </Card>;
}

function CompanyModal({ id, onClose }: { id: string; onClose: () => void }) {
  const r = useApi<{ billing: BillingState; access: Access; seatsUsed: number; organization: { status: string; createdAt: number | null }; subscriptions: SubRow[]; payments: PaymentRow[]; audit: AuditRow[] }>(`/api/platform/billing/companies/${encodeURIComponent(id)}`);
  const { me } = useAdmin();
  async function setStatus(status: "active" | "suspended") {
    if (!(await confirmDialog({ title: status === "suspended" ? "Suspend this organization?" : "Reactivate this organization?", body: status === "suspended" ? "All its members are signed out of every API until reactivated. No data is deleted." : "Its members can use the app again (subject to their subscription).", confirmLabel: status === "suspended" ? "Suspend" : "Reactivate", tone: status === "suspended" ? "danger" : undefined }))) return;
    try { await api.patch(`/api/platform/organizations/${encodeURIComponent(id)}`, { status }); toast.success(status === "suspended" ? "Organization suspended" : "Organization reactivated"); void r.reload(); }
    catch (e) { toast.error("Couldn’t change status", e instanceof Error ? e.message : undefined); }
  }
  return <Modal title={r.data?.billing.companyName || id} onClose={onClose} wide>
    {r.error ? <ErrorBox {...r.error} /> : !r.data ? <Skeleton className="h-64 w-full" /> : <div className="space-y-5">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Field label="Status" value={<StatusBadge status={r.data.access.effectiveStatus} />} />
        <Field label="Plan" value={r.data.billing.planId ? `${r.data.billing.planId} · ${r.data.billing.billingCycle}` : "—"} />
        <Field label="Employees" value={`${r.data.seatsUsed} / ${r.data.billing.employeeLimit ?? "∞"}`} />
        <Field label="Amount" value={inrPaise(r.data.billing.planAmount)} />
        <Field label="Current period" value={`${fmtDay(r.data.billing.currentPeriodStart)} – ${fmtDay(r.data.billing.currentPeriodEnd)}`} />
        <Field label="Trial" value={r.data.billing.trialEndsAt ? `ends ${fmtDay(r.data.billing.trialEndsAt)}` : r.data.billing.trialUsed ? "used" : "not used"} />
        <Field label="Subscription" value={<span className="break-all font-mono text-xs">{r.data.billing.razorpaySubscriptionId || "—"}</span>} />
        <Field label="Customer" value={<span className="break-all font-mono text-xs">{r.data.billing.razorpayCustomerId || "—"}</span>} />
        <Field label="Access" value={r.data.access.reason} />
        <Field label="Organization" value={<span className="flex items-center gap-2"><StatusBadge status={r.data.organization.status} />{id !== me.organizationId && <button className="btn btn-ghost btn-sm" onClick={() => void setStatus(r.data!.organization.status === "suspended" ? "active" : "suspended")}>{r.data.organization.status === "suspended" ? "Reactivate" : "Suspend"}</button>}</span>} />
      </dl>
      <div><p className="mb-1 text-xs font-medium text-subtle">Subscriptions</p><TableWrap><table className="table"><thead><tr><th>ID</th><th>Plan</th><th>Status</th><th>Created</th></tr></thead>
        <tbody>{r.data.subscriptions.map(s => <tr key={s.id}><td className="font-mono text-xs">{s.id}</td><td>{s.planId} · {s.billingCycle}{s.isTrial ? " · trial" : ""}</td><td><StatusBadge status={s.status} /></td><td className="text-xs">{fmtDT(s.createdAt)}</td></tr>)}</tbody></table></TableWrap></div>
      <div><p className="mb-1 text-xs font-medium text-subtle">Payments</p>{!r.data.payments.length ? <p className="text-sm text-muted">None</p> : <TableWrap><table className="table"><thead><tr><th>Date</th><th>Amount</th><th>Status</th><th>Payment</th></tr></thead>
        <tbody>{r.data.payments.map(p => <tr key={p.id}><td className="text-xs">{fmtDT(p.paymentDate)}</td><td>{inrPaise(p.amount)}</td><td><StatusBadge status={p.status} /></td><td className="font-mono text-xs">{p.razorpayPaymentId}</td></tr>)}</tbody></table></TableWrap>}</div>
      <div><p className="mb-1 text-xs font-medium text-subtle">Audit</p><AuditTable rows={r.data.audit} /></div>
    </div>}
  </Modal>;
}

function Payments({ rows }: { rows: PaymentRow[] }) {
  const [status, setStatus] = useState("");
  const list = rows.filter(p => !status || p.status === status);
  const pg = usePaged(list, 25);
  return <Card title="Recent payments" icon="payments" bodyClass="p-0" actions={<select className="input !w-auto !py-2" value={status} onChange={e => setStatus(e.target.value)} aria-label="Status"><option value="">All</option><option value="captured">Paid</option><option value="failed">Failed</option></select>}>
    {!list.length ? <Empty icon="payments" title="No payments" /> : <TableWrap><table className="table"><thead><tr><th>Date</th><th>Company</th><th>Amount</th><th>Status</th><th>Method</th><th>Payment</th><th>Subscription</th></tr></thead>
      <tbody>{pg.rows.map(p => <tr key={p.id}><td className="whitespace-nowrap text-xs">{fmtDT(p.paymentDate)}</td><td className="font-mono text-xs">{p.companyId}</td><td className="font-medium">{inrPaise(p.amount)}</td><td><StatusBadge status={p.status} /></td><td className="capitalize">{p.method || "—"}</td><td className="font-mono text-xs">{p.razorpayPaymentId}</td><td className="font-mono text-xs">{p.razorpaySubscriptionId}</td></tr>)}</tbody></table></TableWrap>}
    <Pagination {...pg} label="payments" />
  </Card>;
}

function Plans({ onSaved }: { onSaved: () => void }) {
  const r = useApi<{ plans: PlanCfg[]; razorpayConfigured: boolean }>("/api/platform/billing/plans");
  const [edit, setEdit] = useState<PlanCfg | null>(null);
  if (!r.data) return r.error ? <ErrorBox {...r.error} /> : <Skeleton className="h-48 w-full" />;
  return <div className="space-y-4">
    <Alert tone="blue">Razorpay plans can’t be edited. A new price creates a new Razorpay plan the next time someone subscribes; existing subscribers keep the price they authorized until they change plan. A new employee limit applies to every company on the plan immediately (nobody is removed).</Alert>
    {!r.data.razorpayConfigured && <Alert>Razorpay keys aren’t configured on the server.</Alert>}
    <Card bodyClass="p-0"><TableWrap><table className="table">
      <thead><tr><th>Plan</th><th>Monthly</th><th>Yearly</th><th>Employee limit</th><th>Status</th><th>Razorpay plans</th><th /></tr></thead>
      <tbody>{r.data.plans.map(p => <tr key={p.planId}>
        <td className="font-medium">{p.name}<span className="block font-mono text-xs text-subtle">{p.planId}</span></td><td>{inr(p.monthlyPrice)}</td><td>{inr(p.yearlyPrice)}</td><td>{p.employeeLimit}</td>
        <td><StatusBadge status={p.isActive ? "enabled" : "disabled"} /></td>
        <td className="font-mono text-xs">{p.monthlyRazorpayPlanId || <span className="text-subtle">monthly: created on first use</span>}<br />{p.yearlyRazorpayPlanId || <span className="text-subtle">yearly: created on first use</span>}</td>
        <td><button className="btn btn-ghost btn-sm" onClick={() => setEdit(p)} aria-label={`Edit ${p.name}`}><Icon name="edit" size={16} /></button></td>
      </tr>)}</tbody></table></TableWrap></Card>
    {edit && <PlanModal plan={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void r.reload(); onSaved(); }} />}
  </div>;
}

function PlanModal({ plan, onClose, onSaved }: { plan: PlanCfg; onClose: () => void; onSaved: () => void }) {
  const [v, setV] = useState({ name: plan.name, description: plan.description, monthlyPrice: plan.monthlyPrice, yearlyPrice: plan.yearlyPrice, employeeLimit: plan.employeeLimit, features: plan.features.join("\n"), isActive: plan.isActive, monthlyRazorpayPlanId: "", yearlyRazorpayPlanId: "" });
  const [busy, setBusy] = useState(false);
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true);
    try {
      await api.patch("/api/platform/billing/plans", {
        planId: plan.planId, name: v.name, description: v.description, monthlyPrice: v.monthlyPrice, yearlyPrice: v.yearlyPrice, employeeLimit: v.employeeLimit,
        features: v.features.split("\n").map(s => s.trim()).filter(Boolean), isActive: v.isActive,
        ...(v.monthlyRazorpayPlanId.trim() ? { monthlyRazorpayPlanId: v.monthlyRazorpayPlanId.trim() } : {}), ...(v.yearlyRazorpayPlanId.trim() ? { yearlyRazorpayPlanId: v.yearlyRazorpayPlanId.trim() } : {})
      });
      toast.success("Plan saved"); onSaved();
    } catch (err) { toast.error("Couldn’t save", err instanceof Error ? err.message : undefined); setBusy(false); }
  }
  const num = (k: "monthlyPrice" | "yearlyPrice" | "employeeLimit") => (e: React.ChangeEvent<HTMLInputElement>) => setV({ ...v, [k]: Math.round(Number(e.target.value)) });
  return <Modal title={`Edit ${plan.name}`} onClose={onClose} wide>
    <form onSubmit={save} className="grid gap-4 sm:grid-cols-2">
      <div><label className="label" htmlFor="p-name">Name</label><input id="p-name" className="input" value={v.name} maxLength={40} required onChange={e => setV({ ...v, name: e.target.value })} /></div>
      <div><label className="label" htmlFor="p-lim">Employee limit</label><input id="p-lim" type="number" min={1} className="input" value={v.employeeLimit} required onChange={num("employeeLimit")} /></div>
      <div><label className="label" htmlFor="p-m">Monthly price (₹)</label><input id="p-m" type="number" min={1} className="input" value={v.monthlyPrice} required onChange={num("monthlyPrice")} /></div>
      <div><label className="label" htmlFor="p-y">Yearly price (₹)</label><input id="p-y" type="number" min={1} className="input" value={v.yearlyPrice} required onChange={num("yearlyPrice")} /></div>
      <div className="sm:col-span-2"><label className="label" htmlFor="p-d">Description</label><input id="p-d" className="input" maxLength={200} value={v.description} onChange={e => setV({ ...v, description: e.target.value })} /></div>
      <div className="sm:col-span-2"><label className="label" htmlFor="p-f">Features (one per line)</label><textarea id="p-f" className="input min-h-24" value={v.features} onChange={e => setV({ ...v, features: e.target.value })} /></div>
      <div><label className="label" htmlFor="p-rm">Link existing monthly Razorpay plan (optional)</label><input id="p-rm" className="input font-mono" placeholder="plan_…" value={v.monthlyRazorpayPlanId} onChange={e => setV({ ...v, monthlyRazorpayPlanId: e.target.value })} /></div>
      <div><label className="label" htmlFor="p-ry">Link existing yearly Razorpay plan (optional)</label><input id="p-ry" className="input font-mono" placeholder="plan_…" value={v.yearlyRazorpayPlanId} onChange={e => setV({ ...v, yearlyRazorpayPlanId: e.target.value })} /></div>
      <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" checked={v.isActive} onChange={e => setV({ ...v, isActive: e.target.checked })} />Available for new subscriptions and plan changes</label>
      <div className="flex justify-end gap-2 border-t border-line pt-4 sm:col-span-2"><button type="button" className="btn btn-outline" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy}>{busy ? "Saving…" : "Save plan"}</button></div>
    </form>
  </Modal>;
}

function Events() {
  const [status, setStatus] = useState("failed");
  const r = useApi<{ items: EventRow[] }>(`/api/platform/billing/events?status=${status}`);
  const [busy, setBusy] = useState("");
  async function reconcile(id: string) {
    setBusy(id);
    try { const res = await api.post("/api/platform/billing/events", { eventId: id }); toast.success("Reconciled from Razorpay", res.status ? `Status: ${res.status}` : undefined); void r.reload(); }
    catch (e) { toast.error("Couldn’t reconcile", e instanceof Error ? e.message : undefined); } finally { setBusy(""); }
  }
  return <Card title="Webhook events" icon="webhook" bodyClass="p-0" actions={<select className="input !w-auto !py-2" value={status} onChange={e => setStatus(e.target.value)} aria-label="Status">{["failed", "processing", "processed", "ignored", "all"].map(s => <option key={s} value={s}>{s}</option>)}</select>}>
    {r.error ? <div className="p-4"><ErrorBox {...r.error} /></div> : !r.data ? <div className="p-4"><Skeleton className="h-32 w-full" /></div> : !r.data.items.length ? <Empty icon="task_alt" title={status === "failed" ? "No failed events" : "No events"}>Razorpay retries failed deliveries automatically.</Empty> :
      <TableWrap><table className="table"><thead><tr><th>Received</th><th>Event</th><th>Status</th><th>Attempts</th><th>Company</th><th>Subscription</th><th>Error / note</th><th /></tr></thead>
        <tbody>{r.data.items.map(e => <tr key={e.id}>
          <td className="whitespace-nowrap text-xs">{fmtDT(e.receivedAt)}</td><td className="font-mono text-xs">{e.eventType}</td><td><StatusBadge status={e.processingStatus} /></td><td>{e.attempts}</td>
          <td className="font-mono text-xs">{e.companyId || "—"}</td><td className="font-mono text-xs">{e.subscriptionId || "—"}</td><td className="max-w-72 text-xs text-muted">{e.error || e.note || "—"}</td>
          <td>{e.processingStatus === "failed" && e.subscriptionId && <button className="btn btn-outline btn-sm" disabled={busy === e.id} onClick={() => void reconcile(e.id)}>{busy === e.id ? "…" : "Reconcile"}</button>}</td>
        </tr>)}</tbody></table></TableWrap>}
  </Card>;
}

function Audit() {
  const r = useApi<{ items: AuditRow[] }>("/api/platform/billing/audit");
  return <Card title="Subscription audit log" icon="history" bodyClass="p-0">{r.error ? <div className="p-4"><ErrorBox {...r.error} /></div> : !r.data ? <div className="p-4"><Skeleton className="h-32 w-full" /></div> : <AuditTable rows={r.data.items} showCompany />}</Card>;
}

function AuditTable({ rows, showCompany }: { rows: AuditRow[]; showCompany?: boolean }) {
  if (!rows.length) return <Empty icon="history" title="No entries" />;
  return <TableWrap><table className="table"><thead><tr><th>Time</th>{showCompany && <th>Company</th>}<th>Action</th><th>Previous plan</th><th>New plan</th><th>Performed by</th></tr></thead>
    <tbody>{rows.map(x => <tr key={x.id}><td className="whitespace-nowrap text-xs">{fmtDT(x.timestamp)}</td>{showCompany && <td className="font-mono text-xs">{x.companyId}</td>}
      <td className="font-mono text-xs">{x.action}{x.action === "status_change" && ` (${String(x.details.from ?? "—")} → ${String(x.details.to ?? "—")})`}</td><td>{x.previousPlan || "—"}</td><td>{x.newPlan || "—"}</td><td className="font-mono text-xs">{x.performedBy}</td></tr>)}</tbody></table></TableWrap>;
}
