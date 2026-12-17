"use client";
import { useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { Card, Empty, ErrorBox, PageHeader } from "@/components/ui/ui";
import { PageSkeleton } from "@/components/ui/feedback";
import { Tabs } from "@/components/admin/kit";
import { useAdmin } from "@/components/admin/AdminShell";
import { Audit, Companies, Events, OverviewTab, Payments, Plans, type Overview } from "@/components/platform/console";
import { useApi } from "@/lib/useApi";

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
    <PageHeader title="Platform Admin · Subscriptions" subtitle={<>All companies, revenue, payments, plan configuration and webhook health. The full Master Admin panel is at <a className="font-medium text-accent-fg underline" href="/master">/master</a>.</>} actions={<button className="btn btn-outline" onClick={() => void r.reload()}><Icon name="refresh" size={18} />Refresh</button>} />
    <Tabs value={tab} onChange={setTab} tabs={[
      { id: "overview", label: "Overview", icon: "monitoring" }, { id: "companies", label: "Companies", icon: "apartment" }, { id: "payments", label: "Payments", icon: "payments" },
      { id: "plans", label: "Plans", icon: "sell" }, { id: "events", label: "Webhook events", icon: "webhook", badge: d.stats.failedEvents }, { id: "audit", label: "Audit log", icon: "history" }
    ]} />
    {tab === "overview" && <OverviewTab d={d} />}
    {tab === "companies" && <Companies rows={d.companies} selfOrg={me.organizationId} />}
    {tab === "payments" && <Payments rows={d.payments} />}
    {tab === "plans" && <Plans onSaved={() => void r.reload()} />}
    {tab === "events" && <Events />}
    {tab === "audit" && <Audit />}
  </div>;
}

