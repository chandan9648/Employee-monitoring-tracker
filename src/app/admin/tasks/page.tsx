"use client";
import { FormEvent, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Icon } from "@/components/ui/Icon";
import { Alert, Card, Empty, ErrorBox, Modal, PageHeader, Pill, StatCard, StatusBadge, type Tone } from "@/components/ui/ui";
import { PageSkeleton, confirmDialog, toast } from "@/components/ui/feedback";
import { useAdmin } from "@/components/admin/AdminShell";
import { DepartmentSelect, EmployeeSelect, ExportButtons, Pagination, SearchInput, TableWrap, Tabs, pctTxt, todayLocal } from "@/components/admin/kit";
import { api, useApi } from "@/lib/useApi";
import { fmtDT } from "@/lib/format";

type Priority = "low" | "medium" | "high" | "urgent";
type TaskItem = {
  id: string; title: string; description: string; priority: Priority; status: "pending" | "in_progress" | "completed"; progress: number; dueDate: string | null; completionNote: string;
  assignedByName: string; createdAt: number | null; completedAt: number | null; assigneeEmployeeId: string; assigneeName: string; assigneeUid: string | null; department: string; overdue: boolean;
  history: { at: number; status: string; progress: number; note: string }[];
};
type Resp = { items: TaskItem[]; total: number; page: number; pages: number; counts: Record<"all" | "pending" | "in_progress" | "completed" | "overdue", number>;
  perEmployee: { employeeId: string; uid: string | null; name: string; department: string; total: number; completed: number; overdue: number; inProgress: number; completionRate: number | null }[] };
const PRI_TONE: Record<Priority, Tone> = { low: "slate", medium: "blue", high: "amber", urgent: "rose" };

export default function TaskManagement() {
  const sp = useSearchParams();
  const { can } = useAdmin();
  const [tab, setTab] = useState<"tasks" | "people">("tasks");
  const [status, setStatus] = useState(sp.get("status") || "");
  const [emp, setEmp] = useState(sp.get("employeeId") || "");
  const [dep, setDep] = useState("");
  const [pri, setPri] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [modal, setModal] = useState<{ kind: "new" } | { kind: "edit" | "view"; task: TaskItem } | null>(null);
  const qs = new URLSearchParams({ page: String(page), pageSize: "20", ...(status && { status }), ...(emp && { employeeId: emp }), ...(dep && { department: dep }), ...(pri && { priority: pri }), ...(q.trim() && { q: q.trim() }) });
  const r = useApi<Resp>(`/api/admin/tasks?${qs}`);
  const set = <T,>(f: (v: T) => void) => (v: T) => { f(v); setPage(1); };
  if (!r.data) return r.error ? <ErrorBox {...r.error} /> : <PageSkeleton cards={5} />;
  const c = r.data.counts;

  async function remove(t: TaskItem) {
    if (!(await confirmDialog({ title: "Delete this task?", body: `“${t.title}” assigned to ${t.assigneeName} is deleted permanently.`, confirmLabel: "Delete", tone: "danger" }))) return;
    try { await api.del(`/api/admin/tasks/${t.id}`); toast.success("Task deleted"); void r.reload(); }
    catch (x) { toast.error("Couldn’t delete", x instanceof Error ? x.message : undefined); }
  }
  const statusBtn = (s: string, icon: string, tone: Tone, label: string, value: number) =>
    <button className={`text-left ${status === s ? "rounded-2xl ring-2 ring-brand" : ""}`} onClick={() => set(setStatus)(status === s ? "" : s)}><StatCard icon={icon} tone={tone} label={label} value={value} /></button>;

  return <div className="space-y-6">
    <PageHeader title="Task Management" subtitle="Assign work to employees or whole departments and follow progress."
      actions={can("tasks.assign") ? <button className="btn btn-primary" onClick={() => setModal({ kind: "new" })}><Icon name="add_task" size={18} />Assign task</button> : undefined} />
    <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
      {statusBtn("", "checklist", "slate", "All tasks", c.all)}{statusBtn("pending", "radio_button_unchecked", "blue", "Pending", c.pending)}{statusBtn("in_progress", "autorenew", "violet", "In progress", c.in_progress)}
      {statusBtn("completed", "task_alt", "green", "Completed", c.completed)}{statusBtn("overdue", "event_busy", "rose", "Overdue", c.overdue)}
    </div>
    <Tabs value={tab} onChange={setTab} tabs={[{ id: "tasks", label: "Tasks", icon: "list" }, { id: "people", label: "By employee", icon: "group" }]} />

    {tab === "tasks" && <Card bodyClass="p-0" title="Tasks" icon="checklist" actions={<div className="flex flex-wrap gap-2">
      <SearchInput value={q} onChange={set(setQ)} placeholder="Title or assignee…" /><EmployeeSelect value={emp} onChange={set(setEmp)} /><DepartmentSelect value={dep} onChange={set(setDep)} />
      <select className="input !w-auto !py-2" value={pri} onChange={e => set(setPri)(e.target.value)} aria-label="Priority"><option value="">Any priority</option>{(["urgent", "high", "medium", "low"] as const).map(p => <option key={p} value={p} className="capitalize">{p}</option>)}</select>
      <ExportButtons type="tasks" filters={{ preset: "90d", department: dep || undefined, employeeId: emp || undefined }} /></div>}>
      {!r.data.items.length ? <Empty icon="checklist" title="No tasks match">{can("tasks.assign") && "Assign one with the button above."}</Empty> : <TableWrap><table className="table">
        <thead><tr><th>Task</th><th>Assignee</th><th>Priority</th><th>Deadline</th><th>Status</th><th>Progress</th><th>Assigned</th><th /></tr></thead>
        <tbody>{r.data.items.map(t => <tr key={t.id}>
          <td className="max-w-80"><button className="text-left font-medium hover:underline" onClick={() => setModal({ kind: "view", task: t })}>{t.title}</button>{t.description && <p className="truncate text-xs text-subtle">{t.description}</p>}</td>
          <td>{t.assigneeUid ? <Link href={`/admin/employees/${t.assigneeUid}`} className="hover:underline">{t.assigneeName}</Link> : t.assigneeName}<p className="text-xs text-subtle">{t.department || "—"}</p></td>
          <td><Pill tone={PRI_TONE[t.priority]}>{t.priority}</Pill></td>
          <td className={`whitespace-nowrap ${t.overdue ? "font-medium text-rose-600 dark:text-rose-400" : ""}`}>{t.dueDate || "—"}{t.overdue && <span className="block text-[11px]">overdue</span>}</td>
          <td><StatusBadge status={t.status} /></td>
          <td className="w-32"><div className="h-1.5 overflow-hidden rounded-full bg-surface-2"><div className="h-full rounded-full bg-brand" style={{ width: `${t.progress}%` }} /></div><p className="mt-1 text-[11px] text-subtle">{t.progress}%</p></td>
          <td className="whitespace-nowrap text-xs text-muted">{t.createdAt ? fmtDT(t.createdAt) : "—"}<br />by {t.assignedByName || "—"}</td>
          <td className="whitespace-nowrap">{can("tasks.assign") && <div className="flex gap-1">
            <button className="btn btn-ghost btn-sm" onClick={() => setModal({ kind: "edit", task: t })} aria-label="Edit task"><Icon name="edit" size={16} /></button>
            <button className="btn btn-ghost btn-sm text-rose-600 dark:text-rose-400" onClick={() => void remove(t)} aria-label="Delete task"><Icon name="delete" size={16} /></button></div>}</td>
        </tr>)}</tbody></table></TableWrap>}
      <Pagination page={r.data.page} pages={r.data.pages} total={r.data.total} onPage={setPage} label="tasks" />
    </Card>}

    {tab === "people" && <Card bodyClass="p-0" title="Completion by employee" icon="group">
      {!r.data.perEmployee.length ? <Empty icon="group" title="No tasks assigned yet" /> : <TableWrap><table className="table">
        <thead><tr><th>Employee</th><th>Total</th><th>In progress</th><th>Completed</th><th>Overdue</th><th>Completion rate</th></tr></thead>
        <tbody>{r.data.perEmployee.map(p => <tr key={p.employeeId}>
          <td>{p.uid ? <Link href={`/admin/employees/${p.uid}`} className="font-medium hover:underline">{p.name}</Link> : p.name}<p className="text-xs text-subtle">{p.department || "—"}</p></td>
          <td>{p.total}</td><td>{p.inProgress}</td><td>{p.completed}</td><td>{p.overdue ? <button className="font-medium text-rose-600 hover:underline dark:text-rose-400" onClick={() => { setEmp(p.employeeId); setStatus("overdue"); setPage(1); setTab("tasks"); }}>{p.overdue}</button> : 0}</td>
          <td className="w-40"><div className="h-1.5 overflow-hidden rounded-full bg-surface-2"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${p.completionRate || 0}%` }} /></div><p className="mt-1 text-[11px] text-subtle">{pctTxt(p.completionRate)}</p></td>
        </tr>)}</tbody></table></TableWrap>}
    </Card>}

    {modal?.kind === "new" && <NewTask onClose={() => setModal(null)} onSaved={() => { setModal(null); void r.reload(); }} />}
    {modal?.kind === "edit" && <EditTask task={modal.task} onClose={() => setModal(null)} onSaved={() => { setModal(null); void r.reload(); }} />}
    {modal?.kind === "view" && <ViewTask task={modal.task} onClose={() => setModal(null)} />}
  </div>;
}

function NewTask({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const { people, loadPeople } = useAdmin();
  const [mode, setMode] = useState<"people" | "department">("people");
  const [f, setF] = useState({ title: "", description: "", priority: "medium" as Priority, dueDate: "" });
  const [picked, setPicked] = useState<string[]>([]);
  const [dep, setDep] = useState("");
  const [find, setFind] = useState("");
  const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  useEffect(() => { loadPeople(); }, [loadPeople]);
  const staff = useMemo(() => (people || []).filter(p => p.active && !["super_admin", "admin", "hr"].includes(p.role)).sort((a, b) => a.name.localeCompare(b.name)), [people]);
  const shown = staff.filter(p => !find || `${p.name} ${p.employeeId} ${p.department}`.toLowerCase().includes(find.toLowerCase()));
  const depCount = staff.filter(p => p.department === dep).length;
  async function submit(e: FormEvent) {
    e.preventDefault(); setErr("");
    if (mode === "people" && !picked.length) return setErr("Choose at least one employee.");
    if (mode === "department" && !dep) return setErr("Choose a department.");
    setBusy(true);
    try {
      const res = await api.post("/api/admin/tasks", { title: f.title, description: f.description, priority: f.priority, ...(f.dueDate && { dueDate: f.dueDate }), ...(mode === "people" ? { assigneeEmployeeIds: picked } : { department: dep }) });
      toast.success("Task assigned", `${res.created} employee${res.created === 1 ? "" : "s"} notified in their task list`); onSaved();
    } catch (x) { setErr(x instanceof Error ? x.message : "Couldn’t assign"); }
    finally { setBusy(false); }
  }
  return <Modal wide title="Assign task" onClose={onClose}>
    <form onSubmit={submit} className="space-y-4">
      <div><label className="label" htmlFor="t-title">Title *</label><input id="t-title" className="input" required minLength={3} maxLength={140} value={f.title} onChange={e => setF({ ...f, title: e.target.value })} /></div>
      <div><label className="label" htmlFor="t-desc">Description</label><textarea id="t-desc" className="input min-h-24" maxLength={4000} value={f.description} onChange={e => setF({ ...f, description: e.target.value })} /></div>
      <div className="grid grid-cols-2 gap-3">
        <div><label className="label" htmlFor="t-pri">Priority</label><select id="t-pri" className="input" value={f.priority} onChange={e => setF({ ...f, priority: e.target.value as Priority })}>{(["low", "medium", "high", "urgent"] as const).map(p => <option key={p} value={p}>{p[0].toUpperCase() + p.slice(1)}</option>)}</select></div>
        <div><label className="label" htmlFor="t-due">Deadline</label><input id="t-due" type="date" className="input" min={todayLocal()} value={f.dueDate} onChange={e => setF({ ...f, dueDate: e.target.value })} /></div>
      </div>
      <div>
        <div className="mb-2 flex gap-2"><button type="button" className={`btn btn-sm ${mode === "people" ? "btn-primary" : "btn-outline"}`} onClick={() => setMode("people")}>Employees</button><button type="button" className={`btn btn-sm ${mode === "department" ? "btn-primary" : "btn-outline"}`} onClick={() => setMode("department")}>Whole department</button></div>
        {mode === "people" ? <div className="rounded-xl border border-line">
          <div className="flex items-center gap-2 border-b border-line p-2"><SearchInput value={find} onChange={setFind} placeholder="Find employees…" /><span className="ml-auto text-xs text-muted">{picked.length} selected</span>
            {!!shown.length && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPicked(v => [...new Set([...v, ...shown.map(s => s.employeeId)])])}>Select shown</button>}
            {!!picked.length && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPicked([])}>Clear</button>}</div>
          <ul className="max-h-56 overflow-y-auto p-1">{people === null ? <li className="p-3 text-sm text-muted">Loading…</li> : !shown.length ? <li className="p-3 text-sm text-muted">No employees</li> : shown.map(p => <li key={p.uid}>
            <label className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-surface-2"><input type="checkbox" checked={picked.includes(p.employeeId)} onChange={e => setPicked(v => e.target.checked ? [...v, p.employeeId] : v.filter(x => x !== p.employeeId))} />
              <span className="font-medium">{p.name}</span><span className="text-xs text-subtle">{p.department || "—"} · {p.employeeId}</span></label></li>)}</ul>
        </div> : <div className="flex items-center gap-3"><DepartmentSelect value={dep} onChange={setDep} />{dep && <span className="text-sm text-muted">{depCount} active employee{depCount === 1 ? "" : "s"} each get their own copy</span>}</div>}
      </div>
      {err && <Alert tone="rose">{err}</Alert>}
      <div className="flex justify-end gap-2"><button type="button" className="btn btn-outline" onClick={onClose}>Cancel</button><button disabled={busy} className="btn btn-primary"><Icon name="send" size={18} />{busy ? "Assigning…" : "Assign"}</button></div>
    </form>
  </Modal>;
}

function EditTask({ task, onClose, onSaved }: { task: TaskItem; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ title: task.title, description: task.description, priority: task.priority, dueDate: task.dueDate || "", status: task.status, assignee: task.assigneeEmployeeId });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  async function submit(e: FormEvent) {
    e.preventDefault(); setErr(""); setBusy(true);
    const body: Record<string, unknown> = {};
    if (f.title !== task.title) body.title = f.title;
    if (f.description !== task.description) body.description = f.description;
    if (f.priority !== task.priority) body.priority = f.priority;
    if (f.dueDate !== (task.dueDate || "")) body.dueDate = f.dueDate || null;
    if (f.status !== task.status) body.status = f.status;
    if (f.assignee !== task.assigneeEmployeeId) body.assigneeEmployeeId = f.assignee;
    if (!Object.keys(body).length) { setBusy(false); return onClose(); }
    try { await api.patch(`/api/admin/tasks/${task.id}`, body); toast.success("Task updated", body.assigneeEmployeeId ? "Reassigned and the new assignee was notified" : undefined); onSaved(); }
    catch (x) { setErr(x instanceof Error ? x.message : "Couldn’t save"); }
    finally { setBusy(false); }
  }
  return <Modal title="Edit task" onClose={onClose}>
    <form onSubmit={submit} className="space-y-4">
      <div><label className="label" htmlFor="e-title">Title</label><input id="e-title" className="input" required minLength={3} maxLength={140} value={f.title} onChange={e => setF({ ...f, title: e.target.value })} /></div>
      <div><label className="label" htmlFor="e-desc">Description</label><textarea id="e-desc" className="input min-h-24" maxLength={4000} value={f.description} onChange={e => setF({ ...f, description: e.target.value })} /></div>
      <div className="grid grid-cols-2 gap-3">
        <div><label className="label" htmlFor="e-pri">Priority</label><select id="e-pri" className="input" value={f.priority} onChange={e => setF({ ...f, priority: e.target.value as Priority })}>{(["low", "medium", "high", "urgent"] as const).map(p => <option key={p} value={p}>{p[0].toUpperCase() + p.slice(1)}</option>)}</select></div>
        <div><label className="label" htmlFor="e-due">Deadline</label><input id="e-due" type="date" className="input" value={f.dueDate} onChange={e => setF({ ...f, dueDate: e.target.value })} /></div>
        <div><label className="label" htmlFor="e-status">Status</label><select id="e-status" className="input" value={f.status} onChange={e => setF({ ...f, status: e.target.value as TaskItem["status"] })}><option value="pending">Pending</option><option value="in_progress">In progress</option><option value="completed">Completed</option></select></div>
        <div><span className="label">Assignee</span><EmployeeSelect value={f.assignee} onChange={v => setF({ ...f, assignee: v })} allLabel={null} className="!w-full" /></div>
      </div>
      {err && <Alert tone="rose">{err}</Alert>}
      <div className="flex justify-end gap-2"><button type="button" className="btn btn-outline" onClick={onClose}>Cancel</button><button disabled={busy} className="btn btn-primary">{busy ? "Saving…" : "Save"}</button></div>
    </form>
  </Modal>;
}

function ViewTask({ task: t, onClose }: { task: TaskItem; onClose: () => void }) {
  return <Modal title={t.title} onClose={onClose}>
    <div className="space-y-4 text-sm">
      <div className="flex flex-wrap gap-2"><StatusBadge status={t.status} /><Pill tone={PRI_TONE[t.priority]}>{t.priority}</Pill>{t.overdue && <Pill tone="rose">overdue</Pill>}<Pill>{t.progress}%</Pill></div>
      {t.description && <p className="whitespace-pre-wrap text-muted">{t.description}</p>}
      <dl className="grid grid-cols-2 gap-3 text-xs"><div><dt className="text-subtle">Assignee</dt><dd className="font-medium">{t.assigneeName}</dd></div><div><dt className="text-subtle">Deadline</dt><dd className="font-medium">{t.dueDate || "—"}</dd></div>
        <div><dt className="text-subtle">Assigned by</dt><dd className="font-medium">{t.assignedByName || "—"}</dd></div><div><dt className="text-subtle">Completed</dt><dd className="font-medium">{t.completedAt ? fmtDT(t.completedAt) : "—"}</dd></div></dl>
      {t.completionNote && <Alert tone="green">{t.completionNote}</Alert>}
      <div><p className="mb-2 text-xs font-medium text-subtle">History</p>
        {!t.history.length ? <p className="text-muted">No updates yet.</p> : <ol className="space-y-2 border-l border-line pl-4">{[...t.history].reverse().map((h, i) => <li key={i}><p className="text-xs text-subtle">{fmtDT(h.at)}</p><p><StatusBadge status={h.status} /> {h.progress}%{h.note && ` · ${h.note}`}</p></li>)}</ol>}
      </div>
    </div>
  </Modal>;
}
