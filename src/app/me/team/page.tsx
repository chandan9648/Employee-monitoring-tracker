"use client";
import { FormEvent, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { Alert, Avatar, Card, Empty, ErrorBox, Modal, PageHeader, Pill, StatCard, StatusBadge } from "@/components/ui/ui";
import { PageSkeleton, toast } from "@/components/ui/feedback";
import { fmtDur, fmtT } from "@/lib/format";
import { ROLE_LABELS } from "@/lib/admin/permissions";
import { api, useApi } from "@/lib/useApi";

type Member = { uid: string; employeeId: string; name: string; designation: string; department: string; role: string;
  today: { status: string; checkInAt: number | null; checkOutAt: number | null; lateMinutes: number; workedSeconds: number } | null; tasks: { open: number; overdue: number } };
type Resp = { date: string; teams: { id: string; name: string; description: string; department: string; memberUids: string[] }[]; members: Member[] };

/** Team view for Manager and Tech leads: only the teams they lead, as assigned by their admin. */
export default function MyTeam() {
  const r = useApi<Resp>("/api/employee/team", { refreshMs: 60_000 });
  const [assign, setAssign] = useState<string[] | null>(null);
  if (!r.data) return r.error ? <ErrorBox {...r.error} /> : <PageSkeleton />;
  const { teams, members } = r.data;
  const byUid = new Map(members.map(m => [m.uid, m]));
  const present = members.filter(m => (m.today?.checkInAt ?? 0) > 0).length;

  return <div className="space-y-6">
    <PageHeader title="My Team" subtitle="Today’s attendance and open tasks for the teams you lead."
      actions={members.length > 0 && <button className="btn btn-primary" onClick={() => setAssign([])}><Icon name="add_task" size={18} />Assign task</button>} />
    {!teams.length ? <Card><Empty icon="groups" title="You don’t lead a team yet">Your admin adds you as a team lead from Teams in the admin console.</Empty></Card> : <>
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard icon="groups" label="Team members" value={members.length} sub={`${teams.length} team${teams.length === 1 ? "" : "s"}`} />
        <StatCard icon="how_to_reg" tone="green" label="Signed in today" value={present} sub={`of ${members.length}`} />
        <StatCard icon="assignment_late" tone="amber" label="Overdue tasks" value={members.reduce((a, m) => a + m.tasks.overdue, 0)} sub={`${members.reduce((a, m) => a + m.tasks.open, 0)} open`} />
      </div>
      {teams.map(t => <Card key={t.id} title={t.name} icon="groups" bodyClass="p-0" actions={t.memberUids.length > 0 && <button className="btn btn-ghost btn-sm" onClick={() => setAssign(t.memberUids)}><Icon name="add_task" size={16} />Assign to team</button>}>
        {!t.memberUids.length ? <p className="p-5 text-sm text-subtle">No active members.</p> :
          <div className="overflow-x-auto"><table className="table"><thead><tr><th>Member</th><th>Today</th><th>First login</th><th>Worked</th><th>Tasks</th></tr></thead>
            <tbody>{t.memberUids.map(u => byUid.get(u)).filter((m): m is Member => !!m).map(m => <tr key={m.uid}>
              <td><div className="flex items-center gap-2"><Avatar name={m.name} size={30} /><div><p className="font-medium">{m.name}</p><p className="text-xs text-subtle">{[ROLE_LABELS[m.role], m.designation].filter(Boolean).join(" · ")}</p></div></div></td>
              <td>{m.today ? <StatusBadge status={m.today.status} /> : "—"}{m.today && m.today.lateMinutes > 0 && <span className="ml-1 text-xs text-accent-fg">{m.today.lateMinutes} min late</span>}</td>
              <td className="text-muted">{fmtT(m.today?.checkInAt)}</td>
              <td className="text-muted">{m.today ? fmtDur(m.today.workedSeconds) : "—"}</td>
              <td>{m.tasks.open ? <Pill tone={m.tasks.overdue ? "rose" : "blue"}>{m.tasks.open} open{m.tasks.overdue ? ` · ${m.tasks.overdue} overdue` : ""}</Pill> : <span className="text-subtle">—</span>}</td>
            </tr>)}</tbody></table></div>}
      </Card>)}
    </>}
    {assign && <AssignTask members={members} preselected={assign} onClose={() => setAssign(null)} onDone={() => { setAssign(null); void r.reload(); }} />}
  </div>;
}

function AssignTask({ members, preselected, onClose, onDone }: { members: Member[]; preselected: string[]; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ title: "", description: "", priority: "medium", dueDate: "" });
  const [who, setWho] = useState<string[]>(preselected);
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError("");
    try {
      const r = await api.post("/api/employee/team", { ...f, ...(f.dueDate ? {} : { dueDate: undefined }), assigneeUids: who });
      toast.success("Task assigned", `${r.created} ${r.created === 1 ? "person" : "people"}`); onDone();
    } catch (err) { setError(err instanceof Error ? err.message : "Couldn’t assign"); setBusy(false); }
  }
  return <Modal title="Assign a task" onClose={onClose}>
    <form onSubmit={submit} className="space-y-4">
      <div><label className="label" htmlFor="tt-title">Title *</label><input id="tt-title" className="input" value={f.title} onChange={e => setF({ ...f, title: e.target.value })} required minLength={3} /></div>
      <div><label className="label" htmlFor="tt-desc">Description</label><textarea id="tt-desc" className="input" rows={3} value={f.description} onChange={e => setF({ ...f, description: e.target.value })} /></div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div><label className="label" htmlFor="tt-pri">Priority</label><select id="tt-pri" className="input" value={f.priority} onChange={e => setF({ ...f, priority: e.target.value })}>{["low", "medium", "high", "urgent"].map(p => <option key={p} value={p}>{p}</option>)}</select></div>
        <div><label className="label" htmlFor="tt-due">Due date</label><input id="tt-due" type="date" className="input" value={f.dueDate} onChange={e => setF({ ...f, dueDate: e.target.value })} /></div>
      </div>
      <div><p className="label">Assign to ({who.length})</p>
        <div className="max-h-56 divide-y divide-line overflow-y-auto rounded-lg border border-line">{members.map(m => <label key={m.uid} className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-surface-2">
          <input type="checkbox" checked={who.includes(m.uid)} onChange={() => setWho(w => (w.includes(m.uid) ? w.filter(x => x !== m.uid) : [...w, m.uid]))} />{m.name}<span className="text-xs text-subtle">{m.designation}</span></label>)}</div></div>
      {error && <Alert tone="rose">{error}</Alert>}
      <div className="flex justify-end gap-2"><button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy || !who.length}>{busy ? "Assigning…" : "Assign"}</button></div>
    </form>
  </Modal>;
}
