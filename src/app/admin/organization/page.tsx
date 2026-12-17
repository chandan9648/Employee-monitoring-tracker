"use client";
import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { Icon } from "@/components/ui/Icon";
import { Alert, Card, ErrorBox, Field, PageHeader, Pill } from "@/components/ui/ui";
import { PageSkeleton, toast } from "@/components/ui/feedback";
import { useAdmin } from "@/components/admin/AdminShell";
import { COMPANY_SIZES } from "@/lib/organization/validation";
import { fmtDT } from "@/lib/format";
import { api, useApi } from "@/lib/useApi";

type Org = { organizationId: string; organizationName: string; status: string; ownerId: string | null; industry: string; companySize: string; createdAt: number | null };

/** Organization identity. Contact details, office locations, GPS and working hours live in System Settings. */
export default function OrganizationProfile() {
  const { me } = useAdmin();
  const r = useApi<Org>("/api/admin/organization");
  const [f, setF] = useState({ organizationName: "", industry: "", companySize: "" });
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  useEffect(() => { if (r.data) setF({ organizationName: r.data.organizationName, industry: r.data.industry, companySize: r.data.companySize }); }, [r.data]);
  if (!r.data) return r.error ? <ErrorBox {...r.error} /> : <PageSkeleton cards={1} />;
  const o = r.data;
  const owner = me.role === "super_admin";

  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError("");
    const body: Record<string, string> = { industry: f.industry, companySize: f.companySize };
    if (owner && f.organizationName.trim() !== o.organizationName) body.organizationName = f.organizationName.trim();
    try { r.setData(await api.patch("/api/admin/organization", body)); toast.success("Organization saved"); }
    catch (err) { setError(err instanceof Error ? err.message : "Couldn’t save"); }
    finally { setBusy(false); }
  }
  return <div className="space-y-6">
    <PageHeader title="Organization Profile" subtitle="Your organization’s identity. Renaming never changes its ID, so nothing linked to it breaks." />
    <div className="grid gap-6 lg:grid-cols-3">
      <Card title="Profile" icon="domain" className="lg:col-span-2">
        <form onSubmit={submit} className="space-y-4">
          <div><label className="label" htmlFor="org-name">Organization name</label><input id="org-name" className="input" value={f.organizationName} onChange={e => setF({ ...f, organizationName: e.target.value })} disabled={!owner} minLength={2} required />
            {!owner && <p className="mt-1 text-xs text-subtle">Only the Super Admin can rename the organization.</p>}</div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div><label className="label" htmlFor="org-ind">Industry</label><input id="org-ind" className="input" value={f.industry} onChange={e => setF({ ...f, industry: e.target.value })} /></div>
            <div><label className="label" htmlFor="org-size">Company size</label><select id="org-size" className="input" value={f.companySize} onChange={e => setF({ ...f, companySize: e.target.value })}><option value="">—</option>{COMPANY_SIZES.map(s => <option key={s} value={s}>{s} people</option>)}</select></div>
          </div>
          {error && <Alert tone="rose">{error}</Alert>}
          <div className="flex justify-end"><button className="btn btn-primary" disabled={busy}>{busy ? "Saving…" : "Save"}</button></div>
        </form>
      </Card>
      <Card title="Workspace" icon="badge">
        <div className="space-y-3">
          <Field label="Organization ID" value={<code className="text-xs">{o.organizationId}</code>} />
          <Field label="Status" value={<Pill tone={o.status === "active" ? "green" : "rose"}>{o.status}</Pill>} />
          <Field label="Created" value={fmtDT(o.createdAt)} />
        </div>
        <div className="mt-4 space-y-2 text-sm">
          <Link href="/admin/settings" className="flex items-center gap-2 text-brand-fg hover:underline"><Icon name="settings" size={18} />Contact details, locations, GPS & working hours</Link>
          <Link href="/admin/billing" className="flex items-center gap-2 text-brand-fg hover:underline"><Icon name="credit_card" size={18} />Subscription & billing</Link>
        </div>
      </Card>
    </div>
  </div>;
}
