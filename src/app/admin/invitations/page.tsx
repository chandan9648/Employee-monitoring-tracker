"use client";
import { FormEvent, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { Alert, Card, Empty, ErrorBox, Modal, PageHeader, Pill, roleTone } from "@/components/ui/ui";
import { PageSkeleton, confirmDialog, toast } from "@/components/ui/feedback";
import { useAdmin } from "@/components/admin/AdminShell";
import { ROLE_LABELS } from "@/lib/admin/permissions";
import { fmtDT } from "@/lib/format";
import { api, useApi } from "@/lib/useApi";

type Invite = { id: string; email: string; name: string; role: string; department: string; designation: string; status: "pending" | "accepted" | "revoked" | "expired"; delivery: string; invitedByName: string; createdAt: number | null; expiresAt: number | null; acceptedAt: number | null };
type Resp = { items: Invite[]; emailConfigured: boolean };
type Created = { id: string; link: string; emailed: boolean; expiresAt: number };
const STATUS_TONE = { pending: "amber", accepted: "green", revoked: "slate", expired: "rose" } as const;

/** Invite HR, managers, tech and employees into this organization by secure, expiring link. */
export default function Invitations() {
  const { me } = useAdmin();
  const r = useApi<Resp>("/api/admin/invitations");
  const [open, setOpen] = useState(false);
  const [link, setLink] = useState<(Created & { email: string }) | null>(null);
  if (!r.data) return r.error ? <ErrorBox {...r.error} /> : <PageSkeleton cards={2} />;
  const items = r.data.items;

  async function resend(i: Invite) {
    try { const x: Created & { email: string } = await api.post(`/api/admin/invitations/${i.id}`, {}); setLink(x); void r.reload(); }
    catch (e) { toast.error("Couldn’t resend", e instanceof Error ? e.message : undefined); }
  }
  async function revoke(i: Invite) {
    if (!(await confirmDialog({ title: `Withdraw the invitation to ${i.email}?`, body: "The link stops working immediately.", confirmLabel: "Withdraw", tone: "danger" }))) return;
    try { await api.del(`/api/admin/invitations/${i.id}`); toast.success("Invitation withdrawn"); void r.reload(); }
    catch (e) { toast.error("Couldn’t withdraw", e instanceof Error ? e.message : undefined); }
  }

  return <div className="space-y-6">
    <PageHeader title="Users & Invitations" subtitle="Invite people into your organization. Each link works once, for the invited email only, and expires after 7 days."
      actions={<button className="btn btn-primary" onClick={() => setOpen(true)}><Icon name="person_add" size={18} />Invite someone</button>} />
    {!r.data.emailConfigured && <Alert tone="blue">Invitation emails aren’t configured on the server (RESEND_API_KEY / EMAIL_FROM), so you’ll get a link to share with the person yourself.</Alert>}
    <Card title="Invitations" icon="mail" bodyClass="p-0">
      {!items.length ? <div className="p-6"><Empty icon="mail" title="No invitations yet">Invite your HR, managers, tech team and employees.</Empty></div> :
        <div className="overflow-x-auto"><table className="table"><thead><tr><th>Person</th><th>Role</th><th>Department</th><th>Status</th><th>Invited</th><th>Expires</th><th /></tr></thead>
          <tbody>{items.map(i => <tr key={i.id}>
            <td><p className="font-medium">{i.name || i.email}</p>{i.name && <p className="text-xs text-subtle">{i.email}</p>}</td>
            <td><Pill tone={roleTone(i.role)}>{ROLE_LABELS[i.role] || i.role}</Pill></td>
            <td className="text-muted">{[i.department, i.designation].filter(Boolean).join(" · ") || "—"}</td>
            <td><Pill tone={STATUS_TONE[i.status]}>{i.status}</Pill>{i.status === "pending" && <span className="ml-1 text-xs text-subtle">{i.delivery === "email" ? "emailed" : "link"}</span>}</td>
            <td className="whitespace-nowrap text-muted">{fmtDT(i.createdAt)}<p className="text-xs text-subtle">{i.invitedByName}</p></td>
            <td className="whitespace-nowrap text-muted">{i.status === "accepted" ? `Joined ${fmtDT(i.acceptedAt)}` : fmtDT(i.expiresAt)}</td>
            <td className="whitespace-nowrap text-right">{(i.status === "pending" || i.status === "expired") && me.assignableRoles.includes(i.role) && <>
              <button className="btn btn-ghost btn-sm" onClick={() => void resend(i)}><Icon name="send" size={16} />{i.status === "expired" ? "Renew" : "New link"}</button>
              {i.status === "pending" && <button className="btn btn-ghost btn-sm text-rose-600" onClick={() => void revoke(i)}>Withdraw</button>}
            </>}</td>
          </tr>)}</tbody></table></div>}
    </Card>
    {open && <InviteForm onClose={() => setOpen(false)} onCreated={x => { setOpen(false); setLink(x); void r.reload(); }} />}
    {link && <Modal title={link.emailed ? "Invitation sent" : "Share this invitation link"} onClose={() => setLink(null)}>
      <div className="space-y-3 text-sm">
        <p>{link.emailed ? <>We emailed the invitation to <b>{link.email}</b>. You can also share this link with them directly:</> : <>Send this link to <b>{link.email}</b> (it is shown only now). Anyone with the link can create this account, so share it privately.</>}</p>
        <div className="flex gap-2"><input className="input font-mono text-xs" readOnly value={link.link} onFocus={e => e.target.select()} />
          <button className="btn btn-outline" onClick={() => void navigator.clipboard.writeText(link.link).then(() => toast.success("Link copied"))}><Icon name="content_copy" size={18} /></button></div>
        <p className="text-xs text-subtle">Valid until {fmtDT(link.expiresAt)}.</p>
      </div>
    </Modal>}
  </div>;
}

function InviteForm({ onClose, onCreated }: { onClose: () => void; onCreated: (x: Created & { email: string }) => void }) {
  const { me } = useAdmin();
  const roles = me.assignableRoles;
  const [f, setF] = useState({ email: "", name: "", role: roles.includes("employee") ? "employee" : roles[0] || "employee", department: "", designation: "" });
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF(p => ({ ...p, [k]: e.target.value }));
  const depts = useApi<{ departments: { id: string | null; name: string }[] }>("/api/admin/departments");

  async function submit(e: FormEvent) {
    e.preventDefault(); setError("");
    let confirmSuperAdmin = false;
    if (f.role === "super_admin") {
      confirmSuperAdmin = await confirmDialog({ title: "Invite another Super Admin?", body: "A Super Admin has full control of the organization, including billing, roles and deleting accounts. Only continue if this is intended.", confirmLabel: "Yes, invite as Super Admin", tone: "danger" });
      if (!confirmSuperAdmin) return;
    }
    setBusy(true);
    try { const x = await api.post("/api/admin/invitations", { ...f, confirmSuperAdmin }); onCreated({ ...x, email: f.email.trim().toLowerCase() }); }
    catch (err) { setError(err instanceof Error ? err.message : "Couldn’t invite"); setBusy(false); }
  }
  return <Modal title="Invite someone" onClose={onClose}>
    <form onSubmit={submit} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div><label className="label" htmlFor="in-email">Work email *</label><input id="in-email" type="email" className="input" value={f.email} onChange={set("email")} required /></div>
        <div><label className="label" htmlFor="in-name">Name</label><input id="in-name" className="input" value={f.name} onChange={set("name")} /></div>
        <div><label className="label" htmlFor="in-role">Role *</label><select id="in-role" className="input" value={f.role} onChange={set("role")}>{roles.map(r => <option key={r} value={r}>{ROLE_LABELS[r] || r}</option>)}</select></div>
        <div><label className="label" htmlFor="in-dept">Department</label><select id="in-dept" className="input" value={f.department} onChange={set("department")}><option value="">—</option>{(depts.data?.departments || []).map(d => <option key={d.name} value={d.name}>{d.name}</option>)}</select></div>
        <div className="sm:col-span-2"><label className="label" htmlFor="in-des">Designation</label><input id="in-des" className="input" value={f.designation} onChange={set("designation")} /></div>
      </div>
      <p className="text-xs text-subtle">HR, Manager, Tech and Employee accounts count toward your plan’s employee limit when the invitation is accepted. Super Admins don’t.</p>
      {error && <Alert tone="rose">{error}</Alert>}
      <div className="flex justify-end gap-2"><button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy}>{busy ? "Inviting…" : "Send invitation"}</button></div>
    </form>
  </Modal>;
}
