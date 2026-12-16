"use client";
import { FormEvent, useMemo, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { Alert, Card, Empty, ErrorBox, Modal, PageHeader, Segmented, StatCard, StatusBadge } from "@/components/ui/ui";
import { PageSkeleton, toast } from "@/components/ui/feedback";
import { PRIORITY_META } from "@/components/employee/meta";
import { api, useApi } from "@/lib/useApi";
import { fmtDT } from "@/lib/format";
import type { Task } from "@/types/employee";

type Resp = { tasks: Task[]; counts: { total: number; pending: number; inProgress: number; completed: number }; completionRate: number | null };
type Filter = "open" | "pending" | "in_progress" | "completed" | "all";
const todayLocal = () => new Date().toLocaleDateString("en-CA");

export default function TasksPage() {
  const r = useApi<Resp>("/api/employee/tasks");
  const [filter, setFilter] = useState<Filter>("open");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<Task | null>(null);
  const list = useMemo(() => (r.data?.tasks || []).filter(t =>
    (filter === "all" || (filter === "open" ? t.status !== "completed" : t.status === filter)) &&
    (!q.trim() || `${t.title} ${t.description}`.toLowerCase().includes(q.trim().toLowerCase()))), [r.data, filter, q]);

  if (!r.data) return r.error ? <ErrorBox {...r.error} /> : <PageSkeleton />;
  const { counts } = r.data;
  const today = todayLocal();
  const overdue = r.data.tasks.filter(t => t.status !== "completed" && t.dueDate && t.dueDate < today).length;

  return <div className="space-y-6">
    <PageHeader title="My Tasks" subtitle="Tasks assigned to you. Update their status and progress as you work — only your manager can assign or reassign tasks." />
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <StatCard icon="pending_actions" tone="amber" label="Pending" value={counts.pending} sub={overdue ? `${overdue} overdue` : "None overdue"} />
      <StatCard icon="autorenew" tone="blue" label="In progress" value={counts.inProgress} />
      <StatCard icon="task_alt" tone="green" label="Completed" value={counts.completed} />
      <StatCard icon="donut_large" tone="violet" label="Completion rate" value={r.data.completionRate != null ? `${r.data.completionRate}%` : "—"} sub={`${counts.completed} of ${counts.total} tasks`} />
    </div>

    <Card bodyClass="p-0">
      <div className="flex flex-wrap items-center gap-3 border-b border-line p-4">
        <Segmented value={filter} onChange={setFilter} options={[["open", `Open (${counts.pending + counts.inProgress})`], ["pending", "Pending"], ["in_progress", "In progress"], ["completed", "Completed"], ["all", "All"]]} />
        <div className="relative min-w-48 flex-1"><Icon name="search" size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-subtle" />
          <input className="input !py-2 !pl-10" placeholder="Search tasks" value={q} onChange={e => setQ(e.target.value)} /></div>
      </div>
      {!list.length ? <Empty icon="task_alt" title={r.data.tasks.length ? "No tasks match" : "No tasks assigned yet"}>{!r.data.tasks.length && "When your manager assigns you a task, it appears here and you get a notification."}</Empty>
        : <ul className="divide-y divide-line">{list.map(t => {
          const late = t.status !== "completed" && t.dueDate && t.dueDate < today;
          return <li key={t.id}><button onClick={() => setOpen(t)} className="flex w-full flex-wrap items-center gap-4 px-5 py-4 text-left transition hover:bg-surface-2">
            <span className={`rounded-md px-2 py-0.5 text-xs font-medium ${PRIORITY_META[t.priority].cls}`}>{PRIORITY_META[t.priority].label}</span>
            <span className="min-w-0 flex-1">
              <span className={`block font-medium ${t.status === "completed" ? "text-muted line-through" : ""}`}>{t.title}</span>
              {t.description && <span className="line-clamp-1 block text-sm text-muted">{t.description}</span>}
              <span className="mt-1 flex flex-wrap gap-3 text-xs text-subtle">
                <span className={`inline-flex items-center gap-1 ${late ? "font-medium text-rose-600 dark:text-rose-400" : ""}`}><Icon name="event" size={14} />{t.dueDate ? `${late ? "Overdue · " : "Due "}${t.dueDate}` : "No deadline"}</span>
                {t.assignedByName && <span className="inline-flex items-center gap-1"><Icon name="person" size={14} />{t.assignedByName}</span>}
              </span>
            </span>
            <span className="w-32"><span className="mb-1 flex justify-between text-xs text-muted"><span>Progress</span><span>{t.progress}%</span></span>
              <span className="block h-1.5 overflow-hidden rounded-full bg-surface-2"><span className="block h-full rounded-full bg-accent" style={{ width: `${t.progress}%` }} /></span></span>
            <StatusBadge status={t.status} />
          </button></li>;
        })}</ul>}
    </Card>

    {open && <TaskModal task={open} onClose={() => setOpen(null)} onSaved={t => { setOpen(t); r.setData(d => d && ({ ...d, tasks: d.tasks.map(x => x.id === t.id ? t : x) })); void r.reload(); }} />}
  </div>;
}

function TaskModal({ task, onClose, onSaved }: { task: Task; onClose: () => void; onSaved: (t: Task) => void }) {
  const [status, setStatus] = useState(task.status);
  const [progress, setProgress] = useState(task.progress);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const changed = status !== task.status || progress !== task.progress || note.trim();
  async function submit(e: FormEvent) {
    e.preventDefault(); if (!changed) return;
    setBusy(true); setError("");
    try {
      const body: Record<string, unknown> = {};
      if (status !== task.status) body.status = status;
      if (progress !== task.progress) body.progress = progress;
      if (note.trim()) body.note = note.trim();
      const r = await api.patch(`/api/employee/tasks/${task.id}`, body);
      toast.success(r.task.status === "completed" ? "Task completed 🎉" : "Task updated");
      setNote(""); onSaved(r.task);
    } catch (err) { setError(err instanceof Error ? err.message : "Couldn’t update the task."); }
    finally { setBusy(false); }
  }
  return <Modal title={task.title} onClose={onClose} wide>
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2"><span className={`rounded-md px-2 py-0.5 text-xs font-medium ${PRIORITY_META[task.priority].cls}`}>{PRIORITY_META[task.priority].label} priority</span><StatusBadge status={task.status} />
        {task.dueDate && <span className="inline-flex items-center gap-1 text-xs text-muted"><Icon name="event" size={14} />Due {task.dueDate}</span>}
        {task.assignedByName && <span className="inline-flex items-center gap-1 text-xs text-muted"><Icon name="person" size={14} />Assigned by {task.assignedByName}</span>}</div>
      {task.description ? <p className="whitespace-pre-wrap text-sm">{task.description}</p> : <p className="text-sm text-muted">No description.</p>}
      {task.completionNote && <Alert tone="green">Completion note: {task.completionNote}</Alert>}

      <form onSubmit={submit} className="space-y-4 rounded-xl border border-line bg-surface-2 p-4">
        <div><label className="label">Status</label>
          <Segmented value={status} onChange={v => { setStatus(v); if (v === "completed") setProgress(100); if (v === "pending") setProgress(0); }} options={[["pending", "Pending"], ["in_progress", "In progress"], ["completed", "Completed"]]} /></div>
        <div><label className="label" htmlFor="prog">Progress — {progress}%</label>
          <input id="prog" type="range" min={0} max={100} step={5} value={progress} onChange={e => { const v = Number(e.target.value); setProgress(v); if (v === 100) setStatus("completed"); else if (status === "completed" || (status === "pending" && v > 0)) setStatus("in_progress"); }} className="w-full accent-[var(--accent)]" /></div>
        <div><label className="label" htmlFor="note">{status === "completed" ? "Completion note" : "Note (optional)"}</label>
          <textarea id="note" className="input min-h-20" value={note} onChange={e => setNote(e.target.value)} placeholder={status === "completed" ? "What was done, links, anything the reviewer should know" : "Progress update"} maxLength={1000} /></div>
        {error && <Alert tone="rose">{error}</Alert>}
        <div className="flex justify-end gap-2"><button type="button" onClick={onClose} className="btn btn-outline">Close</button><button disabled={busy || !changed} className="btn btn-accent"><Icon name="save" size={18} />{busy ? "Saving…" : "Save update"}</button></div>
      </form>

      <div><h3 className="mb-2 text-sm font-semibold">History</h3>
        {task.history.length ? <ol className="relative space-y-3 border-l border-line pl-5">{[...task.history].reverse().map((h, i) => <li key={i} className="relative">
          <span className="absolute -left-[25px] top-1 h-2.5 w-2.5 rounded-full bg-accent ring-4 ring-surface" />
          <p className="text-sm"><StatusBadge status={h.status} /> <span className="ml-1 text-muted">{h.progress}%</span></p>
          {h.note && <p className="mt-1 text-sm text-muted">{h.note}</p>}
          <p className="text-xs text-subtle">{fmtDT(h.at)}</p>
        </li>)}</ol> : <p className="text-sm text-muted">Created {fmtDT(task.createdAt)}. No updates yet.</p>}
      </div>
    </div>
  </Modal>;
}
