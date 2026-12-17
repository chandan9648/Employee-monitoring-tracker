"use client";
import { useMemo, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { Card, Empty, ErrorBox, PageHeader, Pill, StatCard, StatusBadge, roleTone } from "@/components/ui/ui";
import { PageSkeleton, Skeleton } from "@/components/ui/feedback";
import { HBars, Pagination, SearchInput, TableWrap, Tabs, sortRows, usePaged } from "@/components/admin/kit";
import { Audit, CompanyModal, Events, Payments, Plans, type Overview } from "@/components/platform/console";
import { ROLE_LABELS } from "@/lib/admin/permissions";
import { fmtDay, inr, inrPaise } from "@/lib/billing/checkout";
import { useApi } from "@/lib/useApi";
import type { MasterRow } from "@/lib/platform/master-core";

type Stats = {
  companies: number; purchased: number; paying: number; freeTrial: number; expired: number; noPlan: number; suspended: number;
  employees: number; accounts: number; revenuePaise: number; mrr: number; arr: number; newThisMonth: number;
  signups: { month: string; count: number }[]; byPlan: { plan: string; count: number }[];
};
type Master = { stats: Stats; rows: MasterRow[]; planName: Record<string, string> };
type Member = { uid: string; employeeId: string | null; name: string; email: string; phone: string; role: string; department: string; designation: string; active: boolean; createdAt: number | null };
type OrgDetail = { organization: { id: string; name: string | null; status: string; email: string | null; mobile: string | null; website: string | null; industry: string | null; companySize: string | null; address: string | null; createdAt: number | null }; members: Member[] };
type TabId = "overview" | "companies" | "payments" | "plans" | "events" | "audit";

/** Master Admin panel: every company, who bought which plan, how many employees each has, revenue and payments. */
export default function MasterPage() {
  const [tab, setTab] = useState<TabId>("overview");
  const r = useApi<Master>("/api/platform/master");
  // Payments list comes from the existing platform billing overview.
  const billing = useApi<Overview>(tab === "payments" ? "/api/platform/billing" : null);
  if (!r.data) return r.error ? <ErrorBox {...r.error} /> : <PageSkeleton />;
  const d = r.data;
  return <div className="space-y-6">
    <PageHeader title="Master Admin" subtitle="Every company on the platform: subscriptions, employees, revenue and payments." actions={<button className="btn btn-outline" onClick={() => void r.reload()}><Icon name="refresh" size={18} />Refresh</button>} />
    <Tabs value={tab} onChange={setTab} tabs={[
      { id: "overview", label: "Overview", icon: "monitoring" }, { id: "companies", label: "Companies", icon: "apartment", badge: d.stats.companies },
      { id: "payments", label: "Payments", icon: "payments" }, { id: "plans", label: "Plans", icon: "sell" },
      { id: "events", label: "Webhook events", icon: "webhook" }, { id: "audit", label: "Audit log", icon: "history" }
    ]} />
    {tab === "overview" && <OverviewTab d={d} onOpen={() => setTab("companies")} />}
    {tab === "companies" && <CompaniesTab d={d} />}
    {tab === "payments" && (billing.data ? <Payments rows={billing.data.payments} /> : billing.error ? <ErrorBox {...billing.error} /> : <Skeleton className="h-48 w-full" />)}
    {tab === "plans" && <Plans onSaved={() => void r.reload()} />}
    {tab === "events" && <Events />}
    {tab === "audit" && <Audit />}
  </div>;
}

const planLabel = (r: MasterRow, names: Record<string, string>) => (r.planId ? `${names[r.planId] || r.planId}${r.billingCycle && r.planId !== "free" ? ` · ${r.billingCycle}` : ""}` : "—");
const monthLabel = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-IN", { month: "short", year: "2-digit", timeZone: "UTC" });

function OverviewTab({ d, onOpen }: { d: Master; onOpen: () => void }) {
  const s = d.stats;
  const top = [...d.rows].sort((a, b) => b.seatsUsed - a.seatsUsed).slice(0, 8);
  return <div className="space-y-6">
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <StatCard icon="apartment" label="Registered companies" value={s.companies} sub={`${s.newThisMonth} new this month`} tone="slate" />
      <StatCard icon="shopping_cart" label="Bought a subscription" value={s.purchased} sub={`${s.paying} paying right now`} tone="green" />
      <StatCard icon="hourglass_top" label="On free plan" value={s.freeTrial} sub={`${s.noPlan} haven’t chosen a plan`} tone="blue" />
      <StatCard icon="event_busy" label="Expired / cancelled" value={s.expired} sub={s.suspended ? `${s.suspended} suspended` : "none suspended"} tone="rose" />
      <StatCard icon="groups" label="Employees (all companies)" value={s.employees} sub={`${s.accounts} accounts incl. owners`} tone="violet" />
      <StatCard icon="payments" label="Revenue collected" value={inrPaise(s.revenuePaise)} sub="all captured payments" tone="green" />
      <StatCard icon="currency_rupee" label="Monthly recurring revenue" value={inr(s.mrr)} sub={`ARR ${inr(s.arr)}`} tone="amber" />
      <StatCard icon="person_add" label="Avg. employees / company" value={s.companies ? (s.employees / s.companies).toFixed(1) : "0"} tone="slate" />
    </div>
    <div className="grid gap-6 lg:grid-cols-2">
      <Card title="New companies (last 6 months)" icon="trending_up">
        {s.signups.some(x => x.count) ? <HBars rows={s.signups.map(x => ({ label: monthLabel(x.month), value: x.count }))} format={v => String(Math.round(v))} ariaLabel="New companies per month" /> : <Empty icon="trending_up" title="No sign-ups yet" />}
      </Card>
      <Card title="Paying companies by plan" icon="bar_chart">
        {s.byPlan.length ? <HBars rows={s.byPlan.map(x => ({ label: x.plan.replace(/^\w+/, p => d.planName[p] || p), value: x.count }))} format={v => String(Math.round(v))} ariaLabel="Paying companies by plan" slot={2} /> : <Empty icon="bar_chart" title="No paying companies yet" />}
      </Card>
    </div>
    <Card title="Largest companies" icon="groups" bodyClass="p-0" actions={<button className="btn btn-ghost btn-sm" onClick={onOpen}>All companies<Icon name="chevron_right" size={18} /></button>}>
      {!top.length ? <Empty icon="apartment" title="No companies yet" /> : <TableWrap><table className="table">
        <thead><tr><th>Company</th><th>Plan</th><th>Status</th><th>Employees</th><th>Paid</th></tr></thead>
        <tbody>{top.map(r => <tr key={r.organizationId}><td className="font-medium">{r.name}</td><td>{planLabel(r, d.planName)}</td><td><StatusBadge status={r.effectiveStatus} /></td><td>{r.seatsUsed}{r.employeeLimit ? ` / ${r.employeeLimit}` : ""}</td><td>{r.totalPaid ? inrPaise(r.totalPaid) : "—"}</td></tr>)}</tbody>
      </table></TableWrap>}
    </Card>
  </div>;
}

type SortKey = "createdAt" | "name" | "seatsUsed" | "totalPaid";

function CompaniesTab({ d }: { d: Master }) {
  const [q, setQ] = useState(""), [filter, setFilter] = useState("");
  const [sort, setSort] = useState<SortKey>("createdAt");
  const [open, setOpen] = useState<string | null>(null);
  const list = useMemo(() => {
    const ql = q.trim().toLowerCase();
    const rows = d.rows.filter(r => (!ql || `${r.name} ${r.organizationId} ${r.ownerEmail || ""} ${r.ownerName || ""} ${r.mobile || ""}`.toLowerCase().includes(ql)) && (
      !filter || (filter === "purchased" ? r.purchased : filter === "paying" ? r.paying : filter === "free" ? r.subscriptionStatus === "free_trial" : filter === "none" ? r.subscriptionStatus === "none" : filter === "suspended" ? r.status === "suspended" : r.effectiveStatus === filter)));
    return sortRows(rows, sort, sort === "name" ? "asc" : "desc");
  }, [d.rows, q, filter, sort]);
  const pg = usePaged(list, 25);
  return <Card bodyClass="p-0" title={`Companies (${list.length})`} icon="apartment" actions={<>
    <SearchInput value={q} onChange={setQ} placeholder="Company, owner, email, phone…" />
    <select className="input !w-auto !py-2" value={filter} onChange={e => setFilter(e.target.value)} aria-label="Filter">
      <option value="">All companies</option><option value="purchased">Bought a subscription</option><option value="paying">Paying now</option><option value="free">Free plan</option>
      <option value="none">No plan chosen</option><option value="expired">Expired</option><option value="cancelled">Cancelled</option><option value="halted">Halted</option><option value="suspended">Suspended</option>
    </select>
    <select className="input !w-auto !py-2" value={sort} onChange={e => setSort(e.target.value as SortKey)} aria-label="Sort">
      <option value="createdAt">Newest first</option><option value="seatsUsed">Most employees</option><option value="totalPaid">Most paid</option><option value="name">Name A–Z</option>
    </select>
  </>}>
    {!list.length ? <Empty icon="apartment" title="No companies match" /> : <TableWrap><table className="table">
      <thead><tr><th>Company</th><th>Owner</th><th>Plan</th><th>Status</th><th>Employees</th><th>Total paid</th><th>Joined</th><th /></tr></thead>
      <tbody>{pg.rows.map(r => <tr key={r.organizationId} className="cursor-pointer" onClick={() => setOpen(r.organizationId)}>
        <td><span className="font-medium">{r.name}</span>{r.status === "suspended" && <> <Pill tone="rose">suspended</Pill></>}<span className="block font-mono text-xs text-subtle">{r.organizationId}</span></td>
        <td><span className="block">{r.ownerName || "—"}</span><span className="block text-xs text-muted">{r.ownerEmail || ""}{r.mobile ? ` · ${r.mobile}` : ""}</span></td>
        <td className="whitespace-nowrap">{planLabel(r, d.planName)}</td>
        <td><StatusBadge status={r.effectiveStatus} />{r.subscriptionStatus === "free_trial" && r.trialEndsAt && <span className="block text-xs text-muted">ends {fmtDay(r.trialEndsAt)}</span>}</td>
        <td className="whitespace-nowrap"><span className="font-medium">{r.seatsUsed}</span>{r.employeeLimit ? <span className="text-muted"> / {r.employeeLimit}</span> : ""}<span className="block text-xs text-muted">{r.members} accounts</span></td>
        <td className="whitespace-nowrap">{r.totalPaid ? <>{inrPaise(r.totalPaid)}<span className="block text-xs text-muted">{r.payments} payment{r.payments === 1 ? "" : "s"}</span></> : "—"}</td>
        <td className="whitespace-nowrap text-xs">{fmtDay(r.createdAt)}</td>
        <td><Icon name="chevron_right" size={18} className="text-subtle" /></td>
      </tr>)}</tbody></table></TableWrap>}
    <Pagination {...pg} label="companies" />
    {open && <CompanyModal id={open} onClose={() => setOpen(null)} extra={<Members id={open} row={d.rows.find(r => r.organizationId === open)} />} />}
  </Card>;
}

/** Every account in one company: shown inside the company modal. */
function Members({ id, row }: { id: string; row?: MasterRow }) {
  const r = useApi<OrgDetail>(`/api/platform/organizations/${encodeURIComponent(id)}`);
  const [q, setQ] = useState("");
  if (r.error) return <ErrorBox {...r.error} />;
  if (!r.data) return <Skeleton className="h-32 w-full" />;
  const o = r.data.organization;
  const ql = q.trim().toLowerCase();
  const list = r.data.members.filter(m => !ql || `${m.name} ${m.email} ${m.employeeId || ""} ${m.department}`.toLowerCase().includes(ql));
  return <div className="space-y-4">
    {(o.email || o.mobile || o.industry || o.companySize) && <p className="text-sm text-muted">
      {[o.email, o.mobile, o.industry, o.companySize && `${o.companySize} people`, o.website].filter(Boolean).join(" · ")}
    </p>}
    {row && Object.keys(row.byRole).length > 0 && <div className="flex flex-wrap gap-2">{Object.entries(row.byRole).map(([role, n]) => <Pill key={role} tone={roleTone(role)}>{ROLE_LABELS[role as keyof typeof ROLE_LABELS] || role}: {n}</Pill>)}</div>}
    <div>
      <div className="mb-1 flex items-center justify-between gap-2"><p className="text-xs font-medium text-subtle">Employees &amp; accounts ({r.data.members.length})</p><SearchInput value={q} onChange={setQ} placeholder="Search people…" /></div>
      {!list.length ? <p className="text-sm text-muted">No accounts</p> : <TableWrap><table className="table">
        <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Department</th><th>Status</th><th>Added</th></tr></thead>
        <tbody>{list.map(m => <tr key={m.uid}>
          <td><span className="font-medium">{m.name || "—"}</span>{m.employeeId && <span className="block font-mono text-xs text-subtle">{m.employeeId}</span>}</td>
          <td className="text-xs">{m.email}{m.phone && <span className="block text-muted">{m.phone}</span>}</td>
          <td><Pill tone={roleTone(m.role)}>{ROLE_LABELS[m.role as keyof typeof ROLE_LABELS] || m.role}</Pill></td>
          <td className="text-xs">{[m.department, m.designation].filter(Boolean).join(" · ") || "—"}</td>
          <td><StatusBadge status={m.active ? "active" : "inactive"} /></td>
          <td className="whitespace-nowrap text-xs">{fmtDay(m.createdAt)}</td>
        </tr>)}</tbody></table></TableWrap>}
    </div>
  </div>;
}

