"use client";
import { FormEvent, useEffect, useMemo, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { Alert, Avatar, Card, Empty, ErrorBox, Modal, PageHeader, Pill } from "@/components/ui/ui";
import { PageSkeleton, confirmDialog, toast } from "@/components/ui/feedback";
import { type LiteEmployee, useAdmin } from "@/components/admin/AdminShell";
import { SearchInput } from "@/components/admin/kit";
import { ROLE_LABELS, TEAM_LEAD_ROLES } from "@/lib/admin/permissions";
import { api, useApi } from "@/lib/useApi";

type Team = { id: string; name: string; description: string; department: string; leadUids: string[]; memberUids: string[] };

/** Teams group people under Manager / Tech leads, who then see that team in their own panel. */
export default function Teams() {
  const { people, loadPeople } = useAdmin();
  const r = useApi<{ items: Team[] }>("/api/admin/teams");
  const [edit, setEdit] = useState<Team | "new" | null>(null);
  useEffect(() => { loadPeople(); }, [loadPeople]);
  if (!r.data || !people) return r.error ? <ErrorBox {...r.error} /> : <PageSkeleton cards={2} />;
  const byUid = new Map(people.map(p => [p.uid, p]));
  const name = (uid: string) => byUid.get(uid)?.name || "Former member";

  async function remove(t: Team) {
    if (!(await confirmDialog({ title: `Delete team ${t.name}?`, body: "Only the grouping is removed. People, tasks and attendance are not affected.", confirmLabel: "Delete", tone: "danger" }))) return;
    try { await api.del(`/api/admin/teams/${t.id}`); toast.success("Team deleted"); void r.reload(); }
    catch (e) { toast.error("Couldn’t delete", e instanceof Error ? e.message : undefined); }
  }

  return <div className="space-y-6">
    <PageHeader title="Teams" subtitle="Leads (Manager or Tech role) see their team’s attendance and tasks and can assign tasks to its members — nobody else’s."
      actions={<button className="btn btn-primary" onClick={() => setEdit("new")}><Icon name="add" size={18} />New team</button>} />
    {!r.data.items.length ? <Card><Empty icon="groups" title="No teams yet">Create a team, choose its lead and members.</Empty></Card> :
      <div className="grid gap-4 md:grid-cols-2">{r.data.items.map(t => <Card key={t.id} title={t.name} icon="groups" actions={<>
        <button className="btn btn-ghost btn-sm" onClick={() => setEdit(t)}><Icon name="edit" size={16} />Edit</button>
        <button className="btn btn-ghost btn-sm text-rose-600" onClick={() => void remove(t)}><Icon name="delete" size={16} /></button></>}>
        {t.description && <p className="mb-3 text-sm text-muted">{t.description}</p>}
        <p className="text-xs font-medium uppercase text-subtle">Lead{t.leadUids.length === 1 ? "" : "s"}</p>
        <div className="mt-1 flex flex-wrap gap-2">{t.leadUids.length ? t.leadUids.map(u => <Pill key={u} tone="amber">{name(u)}</Pill>) : <span className="text-sm text-subtle">No lead</span>}</div>
        <p className="mt-3 text-xs font-medium uppercase text-subtle">Members ({t.memberUids.length}){t.department && ` · ${t.department}`}</p>
        <div className="mt-1 flex flex-wrap gap-1.5">{t.memberUids.slice(0, 24).map(u => <span key={u} className="inline-flex items-center gap-1.5 rounded-full bg-surface-2 py-0.5 pl-0.5 pr-2 text-xs"><Avatar name={name(u)} size={20} />{name(u)}</span>)}{t.memberUids.length > 24 && <span className="text-xs text-subtle">+{t.memberUids.length - 24}</span>}</div>
      </Card>)}</div>}
    {edit && <TeamForm team={edit === "new" ? null : edit} people={people} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void r.reload(); }} />}
  </div>;
}

function TeamForm({ team, people, onClose, onSaved }: { team: Team | null; people: LiteEmployee[]; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ name: team?.name || "", description: team?.description || "", department: team?.department || "" });
  const [leads, setLeads] = useState<string[]>(team?.leadUids || []);
  const [members, setMembers] = useState<string[]>(team?.memberUids || []);
  const [q, setQ] = useState(""); const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const active = people.filter(p => p.active);
  const leadOptions = active.filter(p => (TEAM_LEAD_ROLES as string[]).includes(p.role));
  const shown = useMemo(() => active.filter(p => p.role !== "super_admin" && (!q || `${p.name} ${p.email} ${p.department}`.toLowerCase().includes(q.toLowerCase()))), [active, q]);
  const departments = [...new Set(active.map(p => p.department).filter(Boolean))].sort();
  const toggle = (list: string[], set: (v: string[]) => void, uid: string) => set(list.includes(uid) ? list.filter(u => u !== uid) : [...list, uid]);

  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError("");
    const body = { ...f, leadUids: leads, memberUids: members };
    try { if (team) await api.patch(`/api/admin/teams/${team.id}`, body); else await api.post("/api/admin/teams", body); toast.success(team ? "Team saved" : "Team created", f.name); onSaved(); }
    catch (err) { setError(err instanceof Error ? err.message : "Couldn’t save"); setBusy(false); }
  }
  return <Modal title={team ? `Edit ${team.name}` : "New team"} onClose={onClose} wide>
    <form onSubmit={submit} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div><label className="label" htmlFor="tm-name">Team name *</label><input id="tm-name" className="input" value={f.name} onChange={e => setF({ ...f, name: e.target.value })} required minLength={2} /></div>
        <div><label className="label" htmlFor="tm-dep">Department</label><select id="tm-dep" className="input" value={f.department} onChange={e => setF({ ...f, department: e.target.value })}><option value="">—</option>{departments.map(d => <option key={d}>{d}</option>)}</select></div>
        <div className="sm:col-span-2"><label className="label" htmlFor="tm-desc">Description</label><input id="tm-desc" className="input" value={f.description} onChange={e => setF({ ...f, description: e.target.value })} /></div>
      </div>
      <div><p className="label">Leads (Manager or Tech)</p>
        {!leadOptions.length ? <p className="text-sm text-subtle">Nobody has the Manager or Tech role yet. Invite one or change a role in Employee Management.</p> :
          <div className="flex flex-wrap gap-2">{leadOptions.map(p => <label key={p.uid} className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 text-sm ${leads.includes(p.uid) ? "border-brand bg-brand-soft" : "border-line"}`}>
            <input type="checkbox" checked={leads.includes(p.uid)} onChange={() => toggle(leads, setLeads, p.uid)} />{p.name}<span className="text-xs text-subtle">{ROLE_LABELS[p.role]}</span></label>)}</div>}
      </div>
      <div><div className="mb-1.5 flex items-center justify-between gap-2"><p className="label !mb-0">Members ({members.length})</p><SearchInput value={q} onChange={setQ} placeholder="Search people…" /></div>
        <div className="max-h-72 divide-y divide-line overflow-y-auto rounded-lg border border-line">{shown.map(p => <label key={p.uid} className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-surface-2">
          <input type="checkbox" checked={members.includes(p.uid)} onChange={() => toggle(members, setMembers, p.uid)} /><Avatar name={p.name} size={26} />
          <span className="flex-1"><span className="font-medium">{p.name}</span><span className="block text-xs text-subtle">{[ROLE_LABELS[p.role], p.department, p.designation].filter(Boolean).join(" · ")}</span></span></label>)}</div>
      </div>
      {error && <Alert tone="rose">{error}</Alert>}
      <div className="flex justify-end gap-2"><button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy}>{busy ? "Saving…" : "Save team"}</button></div>
    </form>
  </Modal>;
}
