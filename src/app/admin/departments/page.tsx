"use client";
import { FormEvent, useMemo, useState } from "react";
import Link from "next/link";
import { Icon } from "@/components/ui/Icon";
import { Alert, Avatar, Card, Empty, ErrorBox, Modal, PageHeader, Pill, StatCard, roleTone } from "@/components/ui/ui";
import { PageSkeleton, confirmDialog, toast } from "@/components/ui/feedback";
import { useAdmin } from "@/components/admin/AdminShell";
import { SearchInput, Tabs } from "@/components/admin/kit";
import { api, useApi } from "@/lib/useApi";

type Member = { uid: string; employeeId: string; name: string; designation: string; role: string; active: boolean; reportingManagerUid: string | null; photo: string | null };
type Dept = { id: string | null; name: string; description: string; headUid: string | null; headName: string | null; designations: string[]; legacy: boolean; members: Member[] };
type Resp = { departments: Dept[]; unassigned: Member[]; hierarchy: Member[] };

export default function DepartmentsTeams() {
  const { can } = useAdmin();
  const [tab, setTab] = useState<"departments" | "hierarchy">("departments");
  const [modal, setModal] = useState<{ kind: "form"; dept: Dept | null } | { kind: "members"; dept: Dept } | null>(null);
  const r = useApi<Resp>("/api/admin/departments");
  if (!r.data) return r.error ? <ErrorBox {...r.error} /> : <PageSkeleton cards={3} />;
  const manage = can("departments.manage");
  const D = r.data;

  async function remove(d: Dept) {
    if (!(await confirmDialog({ title: `Delete ${d.name}?`, body: "Only empty departments can be deleted. Move its members first.", confirmLabel: "Delete", tone: "danger" }))) return;
    try { await api.del(`/api/admin/departments/${d.id}`); toast.success("Department deleted", d.name); void r.reload(); }
    catch (x) { toast.error("Couldn’t delete", x instanceof Error ? x.message : undefined); }
  }
  async function adopt(d: Dept) {
    try { await api.post("/api/admin/departments", { name: d.name, description: "", designations: [...new Set(d.members.map(m => m.designation).filter(Boolean))] }); toast.success("Department saved", d.name); void r.reload(); }
    catch (x) { toast.error("Couldn’t save", x instanceof Error ? x.message : undefined); }
  }
  const done = () => { setModal(null); void r.reload(); };

  return <div className="space-y-6">
    <PageHeader title="Departments" subtitle={<>Departments, their heads, designations and the reporting hierarchy. Teams with Manager/Tech leads are on <Link href="/admin/teams" className="text-brand-fg hover:underline">Teams</Link>.</>}
      actions={manage ? <button className="btn btn-primary" onClick={() => setModal({ kind: "form", dept: null })}><Icon name="add" size={18} />New department</button> : undefined} />
    <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
      <StatCard icon="corporate_fare" tone="blue" label="Departments" value={D.departments.length} />
      <StatCard icon="groups" tone="green" label="Active people" value={D.hierarchy.length} />
      <StatCard icon="badge" tone="violet" label="Designations" value={new Set(D.departments.flatMap(d => d.designations)).size} />
      <StatCard icon="person_alert" tone="amber" label="Without department" value={D.unassigned.filter(m => m.active).length} />
    </div>
    <Tabs value={tab} onChange={setTab} tabs={[{ id: "departments", label: "Departments", icon: "corporate_fare" }, { id: "hierarchy", label: "Reporting hierarchy", icon: "account_tree" }]} />

    {tab === "departments" && <>
      {!D.departments.length ? <Card><Empty icon="corporate_fare" title="No departments yet">{manage && "Create one to group employees and assign work to the whole team."}</Empty></Card> :
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{D.departments.map(d => <div key={d.name} className="card flex flex-col p-5">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0"><h3 className="truncate text-base font-semibold">{d.name}</h3>{d.description && <p className="mt-0.5 line-clamp-2 text-sm text-muted">{d.description}</p>}</div>
            {d.legacy ? <Pill tone="amber">from profiles</Pill> : <Pill>{d.members.length} member{d.members.length === 1 ? "" : "s"}</Pill>}
          </div>
          <p className="mt-3 flex items-center gap-2 text-sm"><Icon name="workspace_premium" size={16} className="text-subtle" />Head: {d.headUid ? <Link className="font-medium hover:underline" href={`/admin/employees/${d.headUid}`}>{d.headName || "—"}</Link> : <span className="text-subtle">not set</span>}</p>
          {!!d.designations.length && <div className="mt-3 flex flex-wrap gap-1">{d.designations.map(x => <Pill key={x} tone="blue">{x}</Pill>)}</div>}
          <div className="mt-4 flex -space-x-2">{d.members.slice(0, 8).map(m => <span key={m.uid} title={m.name} className="rounded-full ring-2 ring-surface"><Avatar name={m.name} src={m.photo} size={28} /></span>)}{d.members.length > 8 && <span className="grid h-7 w-7 place-items-center rounded-full bg-surface-2 text-[10px] ring-2 ring-surface">+{d.members.length - 8}</span>}</div>
          <div className="mt-auto flex flex-wrap gap-1 pt-4">
            <button className="btn btn-outline btn-sm" onClick={() => setModal({ kind: "members", dept: d })}><Icon name="group" size={16} />Members</button>
            {manage && (d.legacy ? <button className="btn btn-outline btn-sm" onClick={() => void adopt(d)}><Icon name="save" size={16} />Save as department</button> : <>
              <button className="btn btn-ghost btn-sm" onClick={() => setModal({ kind: "form", dept: d })} aria-label={`Edit ${d.name}`}><Icon name="edit" size={16} /></button>
              <button className="btn btn-ghost btn-sm text-rose-600 dark:text-rose-400" onClick={() => void remove(d)} aria-label={`Delete ${d.name}`}><Icon name="delete" size={16} /></button></>)}
          </div>
        </div>)}</div>}
      {!!D.unassigned.length && <Alert tone="amber">{D.unassigned.length} account{D.unassigned.length === 1 ? " has" : "s have"} no department: {D.unassigned.slice(0, 6).map(m => m.name).join(", ")}{D.unassigned.length > 6 ? "…" : ""}. Open a department’s members to add them.</Alert>}
    </>}

    {tab === "hierarchy" && <Hierarchy people={D.hierarchy} />}

    {modal?.kind === "form" && <DeptForm dept={modal.dept} people={D.hierarchy} onClose={() => setModal(null)} onSaved={done} />}
    {modal?.kind === "members" && <Members dept={modal.dept} all={[...D.hierarchy, ...D.unassigned.filter(u => !u.active)]} unassigned={D.unassigned} canEdit={manage && !modal.dept.legacy} onClose={() => setModal(null)} onSaved={done} />}
  </div>;
}

function DeptForm({ dept, people, onClose, onSaved }: { dept: Dept | null; people: Member[]; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ name: dept?.name || "", description: dept?.description || "", headUid: dept?.headUid || "", designations: dept?.designations.join(", ") || "" });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  async function submit(e: FormEvent) {
    e.preventDefault(); setErr(""); setBusy(true);
    const body = { name: f.name, description: f.description, headUid: f.headUid || null, designations: [...new Set(f.designations.split(",").map(s => s.trim()).filter(Boolean))] };
    try {
      if (dept?.id) await api.patch(`/api/admin/departments/${dept.id}`, body); else await api.post("/api/admin/departments", body);
      toast.success(dept ? "Department updated" : "Department created", f.name); onSaved();
    } catch (x) { setErr(x instanceof Error ? x.message : "Couldn’t save"); }
    finally { setBusy(false); }
  }
  return <Modal title={dept ? `Edit ${dept.name}` : "New department"} onClose={onClose}>
    <form onSubmit={submit} className="space-y-4">
      <div><label className="label" htmlFor="d-name">Name *</label><input id="d-name" className="input" required minLength={2} maxLength={60} value={f.name} onChange={e => setF({ ...f, name: e.target.value })} />
        {dept && f.name !== dept.name && <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">Renaming updates every member’s profile.</p>}</div>
      <div><label className="label" htmlFor="d-desc">Description</label><textarea id="d-desc" className="input min-h-16" maxLength={300} value={f.description} onChange={e => setF({ ...f, description: e.target.value })} /></div>
      <div><label className="label" htmlFor="d-head">Department head</label><select id="d-head" className="input" value={f.headUid} onChange={e => setF({ ...f, headUid: e.target.value })}><option value="">Not set</option>{[...people].sort((a, b) => a.name.localeCompare(b.name)).map(p => <option key={p.uid} value={p.uid}>{p.name}{p.designation ? ` · ${p.designation}` : ""}</option>)}</select></div>
      <div><label className="label" htmlFor="d-des">Designations</label><input id="d-des" className="input" value={f.designations} onChange={e => setF({ ...f, designations: e.target.value })} placeholder="Sales Executive, Team Lead, Manager" /><p className="mt-1 text-xs text-subtle">Comma separated. Offered when creating or editing employees.</p></div>
      {err && <Alert tone="rose">{err}</Alert>}
      <div className="flex justify-end gap-2"><button type="button" className="btn btn-outline" onClick={onClose}>Cancel</button><button disabled={busy} className="btn btn-primary">{busy ? "Saving…" : "Save"}</button></div>
    </form>
  </Modal>;
}

function Members({ dept, all, unassigned, canEdit, onClose, onSaved }: { dept: Dept; all: Member[]; unassigned: Member[]; canEdit: boolean; onClose: () => void; onSaved: () => void }) {
  const [adding, setAdding] = useState(false);
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const inDept = new Set(dept.members.map(m => m.uid));
  const candidates = useMemo(() => all.filter(p => !inDept.has(p.uid) && p.active && (!q || p.name.toLowerCase().includes(q.toLowerCase()))).sort((a, b) => Number(unassigned.some(u => u.uid === b.uid)) - Number(unassigned.some(u => u.uid === a.uid)) || a.name.localeCompare(b.name)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [all, q, dept, unassigned]);
  async function add() {
    if (!picked.length) return;
    setBusy(true);
    try { await api.patch(`/api/admin/departments/${dept.id}`, { addMembers: picked }); toast.success(`${picked.length} moved to ${dept.name}`); onSaved(); }
    catch (x) { toast.error("Couldn’t add", x instanceof Error ? x.message : undefined); }
    finally { setBusy(false); }
  }
  return <Modal wide title={`${dept.name} · members`} onClose={onClose}>
    {!adding ? <div className="space-y-3">
      {!dept.members.length ? <Empty icon="group" title="No members yet" /> : <ul className="divide-y divide-line">{dept.members.map(m => <li key={m.uid} className="flex items-center gap-3 py-2">
        <Avatar name={m.name} src={m.photo} size={30} /><div className="min-w-0 flex-1"><Link href={`/admin/employees/${m.uid}`} className="font-medium hover:underline">{m.name}</Link><p className="text-xs text-subtle">{m.designation || "—"} · {m.employeeId}</p></div>
        {m.uid === dept.headUid && <Pill tone="amber">head</Pill>}<Pill tone={roleTone(m.role)}>{m.role.replace("_", " ")}</Pill>{!m.active && <Pill tone="rose">inactive</Pill>}</li>)}</ul>}
      {canEdit && <button className="btn btn-primary" onClick={() => setAdding(true)}><Icon name="person_add" size={18} />Add members</button>}
      {!canEdit && dept.legacy && <p className="text-xs text-subtle">Save this as a department to manage its members here.</p>}
    </div> : <div className="space-y-3">
      <div className="flex items-center gap-2"><SearchInput value={q} onChange={setQ} placeholder="Find people…" /><span className="ml-auto text-xs text-muted">{picked.length} selected</span></div>
      <ul className="max-h-72 overflow-y-auto rounded-xl border border-line p-1">{!candidates.length ? <li className="p-3 text-sm text-muted">Nobody else to add</li> : candidates.map(p => <li key={p.uid}>
        <label className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-surface-2"><input type="checkbox" checked={picked.includes(p.uid)} onChange={e => setPicked(v => e.target.checked ? [...v, p.uid] : v.filter(x => x !== p.uid))} />
          <span className="font-medium">{p.name}</span><span className="text-xs text-subtle">{p.designation || "—"}</span>{unassigned.some(u => u.uid === p.uid) && <Pill tone="amber">no department</Pill>}</label></li>)}</ul>
      <p className="text-xs text-subtle">People already in another department are moved here.</p>
      <div className="flex justify-end gap-2"><button className="btn btn-outline" onClick={() => setAdding(false)}>Back</button><button disabled={busy || !picked.length} className="btn btn-primary" onClick={() => void add()}>{busy ? "Saving…" : `Add ${picked.length || ""}`}</button></div>
    </div>}
  </Modal>;
}

function Hierarchy({ people }: { people: Member[] }) {
  const byManager = useMemo(() => {
    const m = new Map<string, Member[]>();
    const ids = new Set(people.map(p => p.uid));
    for (const p of people) { const k = p.reportingManagerUid && ids.has(p.reportingManagerUid) ? p.reportingManagerUid : ""; m.set(k, [...(m.get(k) || []), p]); }
    for (const list of m.values()) list.sort((a, b) => a.name.localeCompare(b.name));
    return m;
  }, [people]);
  const node = (p: Member, depth: number, seen: Set<string>): React.ReactNode => {
    if (seen.has(p.uid) || depth > 12) return null;
    const next = new Set(seen).add(p.uid), kids = byManager.get(p.uid) || [];
    return <li key={p.uid}>
      <div className="flex items-center gap-2 py-1"><Avatar name={p.name} src={p.photo} size={26} /><Link href={`/admin/employees/${p.uid}`} className="text-sm font-medium hover:underline">{p.name}</Link>
        <span className="text-xs text-subtle">{p.designation}</span><Pill tone={roleTone(p.role)}>{p.role.replace("_", " ")}</Pill>{!!kids.length && <span className="text-xs text-subtle">· {kids.length} report{kids.length === 1 ? "" : "s"}</span>}</div>
      {!!kids.length && <ul className="ml-3 border-l border-line pl-4">{kids.map(k => node(k, depth + 1, next))}</ul>}
    </li>;
  };
  const roots = byManager.get("") || [];
  return <Card title="Reporting hierarchy" icon="account_tree">
    {!roots.length ? <Empty icon="account_tree" title="No people" /> : <ul>{roots.map(p => node(p, 0, new Set()))}</ul>}
    <p className="mt-4 text-xs text-subtle">Set an employee’s reporting manager from their profile. People without a manager appear at the top level.</p>
  </Card>;
}
