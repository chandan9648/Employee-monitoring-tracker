"use client";
import { FormEvent, useState } from "react";
import Link from "next/link";
import { Icon } from "@/components/ui/Icon";
import { Card, Empty, ErrorBox, Modal, PageHeader, Pill, StatusBadge } from "@/components/ui/ui";
import { PageSkeleton, toast } from "@/components/ui/feedback";
import { api, useApi } from "@/lib/useApi";
import { fmtDT } from "@/lib/format";

type Ticket = { id: string; number: string; category: string; subject: string; description: string; priority: "low" | "medium" | "high"; status: string; relatedDate: string | null; response: string | null; createdAt: number | null; updatedAt: number | null };
type Contact = { name: string; email?: string; phone?: string };
type Resp = { tickets: Ticket[]; hrContacts: Contact[] };

const CATEGORIES: [string, string, string][] = [
  ["general", "General question", "help"],
  ["attendance_correction", "Attendance issue", "event_busy"],
  ["activity_dispute", "Activity / idle time dispute", "timer_off"],
  ["technical", "Technical problem", "bug_report"],
  ["hr", "HR / policy", "groups"],
  ["payroll", "Payroll", "payments"]
];
const catLabel = (c: string) => CATEGORIES.find(x => x[0] === c)?.[1] || c;
const PRIORITY_TONE = { low: "slate", medium: "blue", high: "rose" } as const;

const FAQ: [string, string][] = [
  ["What is tracked while I work?", "Only whether you are active or idle, which module of the CRM you are on, and counts of interactions. Typed text, passwords and form contents are never recorded."],
  ["How is idle time decided?", "If there is no mouse, keyboard or scroll activity for a few minutes, or the tab is hidden, time counts as idle. Breaks you start are counted separately and are not idle."],
  ["My check-in time is wrong. What do I do?", "Open My Attendance, pick the day and request a correction with the right times and a reason. Your manager or HR reviews it."],
  ["How is my performance calculated?", "From worked hours against the expected daily hours, the share of active versus idle time, attendance and task completion — never from mouse clicks alone. See My Performance for details."],
  ["I forgot to end a break.", "End it now from Break Management. If the recorded break is wrong, raise a ticket with the date so HR can adjust it."]
];

export default function SupportPage() {
  const r = useApi<Resp>("/api/employee/support");
  const [open, setOpen] = useState<Ticket | null>(null);
  if (!r.data) return r.error ? <ErrorBox {...r.error} /> : <PageSkeleton cards={0} />;
  const openCount = r.data.tickets.filter(t => t.status === "open" || t.status === "in_progress").length;

  return <div className="space-y-6">
    <PageHeader title="Help & Support" subtitle="Raise a ticket, contact HR or find quick answers." />
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-6 lg:col-span-2">
        <NewTicket onCreated={() => void r.reload()} />
        <Card title="My tickets" icon="confirmation_number" bodyClass="p-0" actions={openCount ? <Pill tone="amber">{openCount} open</Pill> : undefined}>
          {!r.data.tickets.length ? <Empty icon="support_agent" title="No tickets yet">Tickets you raise and HR’s replies show up here.</Empty>
            : <ul className="divide-y divide-line">{r.data.tickets.map(t => <li key={t.id}>
              <button onClick={() => setOpen(t)} className="flex w-full items-center gap-3 px-5 py-3.5 text-left transition hover:bg-surface-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{t.subject}</p>
                  <p className="text-xs text-muted">{t.number} · {catLabel(t.category)} · {fmtDT(t.createdAt)}</p>
                </div>
                {t.response && <Icon name="mark_chat_unread" size={18} className="text-accent" />}
                <StatusBadge status={t.status} />
              </button>
            </li>)}</ul>}
        </Card>
      </div>
      <div className="space-y-6">
        <Card title="Contact HR" icon="contact_support">
          {!r.data.hrContacts.length ? <p className="text-sm text-muted">No HR contact has been set up yet. Raise a ticket and it will reach HR.</p>
            : <ul className="space-y-3">{r.data.hrContacts.map((c, i) => <li key={i} className="rounded-lg border border-line p-3">
              <p className="font-medium">{c.name}</p>
              {c.email && <a href={`mailto:${c.email}`} className="mt-1 flex items-center gap-2 text-sm text-brand-fg hover:underline"><Icon name="mail" size={16} />{c.email}</a>}
              {c.phone && <a href={`tel:${c.phone.replace(/\s/g, "")}`} className="mt-1 flex items-center gap-2 text-sm text-brand-fg hover:underline"><Icon name="call" size={16} />{c.phone}</a>}
            </li>)}</ul>}
        </Card>
        <Card title="Quick links" icon="bolt" bodyClass="p-2">
          {[["/me/attendance", "event_available", "Request attendance correction"], ["/me/leave", "beach_access", "Apply for leave"], ["/me/breaks", "coffee", "Break management"], ["/me/performance", "insights", "How performance is calculated"]].map(([href, icon, label]) =>
            <Link key={href} href={href} className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm hover:bg-surface-2"><Icon name={icon} size={20} className="text-muted" />{label}<Icon name="chevron_right" size={18} className="ml-auto text-subtle" /></Link>)}
        </Card>
        <Card title="FAQ" icon="quiz" bodyClass="p-2">
          {FAQ.map(([q, a]) => <details key={q} className="group rounded-lg px-3 py-2.5 open:bg-surface-2">
            <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-medium">{q}<Icon name="expand_more" size={18} className="ml-auto text-subtle transition group-open:rotate-180" /></summary>
            <p className="mt-2 text-sm text-muted">{a}</p>
          </details>)}
        </Card>
      </div>
    </div>
    {open && <Modal title={`${open.number} · ${open.subject}`} onClose={() => setOpen(null)}>
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2"><StatusBadge status={open.status} /><Pill tone={PRIORITY_TONE[open.priority] || "slate"}>{open.priority} priority</Pill><Pill tone="slate">{catLabel(open.category)}</Pill>{open.relatedDate && <Pill tone="slate">For {open.relatedDate}</Pill>}</div>
        <p className="whitespace-pre-wrap text-sm">{open.description}</p>
        <p className="text-xs text-muted">Raised {fmtDT(open.createdAt)}{open.updatedAt && open.updatedAt !== open.createdAt ? ` · updated ${fmtDT(open.updatedAt)}` : ""}</p>
        {open.response ? <div className="rounded-lg border border-line bg-surface-2 p-3"><p className="mb-1 text-xs font-medium uppercase tracking-wide text-subtle">Reply from HR</p><p className="whitespace-pre-wrap text-sm">{open.response}</p></div>
          : <p className="text-sm text-muted">No reply yet. You’ll get a notification when HR responds.</p>}
      </div>
    </Modal>}
  </div>;
}

function NewTicket({ onCreated }: { onCreated: () => void }) {
  const [f, setF] = useState({ category: "general", subject: "", description: "", priority: "medium", relatedDate: "" });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF(v => ({ ...v, [k]: e.target.value }));
  const needsDate = f.category === "attendance_correction" || f.category === "activity_dispute";

  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true);
    try {
      const res = await api.post("/api/employee/support", { ...f, relatedDate: f.relatedDate || undefined });
      toast.success(`Ticket ${res.number} created`, "HR will reply here and you’ll be notified.");
      setF({ category: "general", subject: "", description: "", priority: "medium", relatedDate: "" });
      onCreated();
    } catch (err) { toast.error("Couldn’t create the ticket", err instanceof Error ? err.message : undefined); }
    finally { setBusy(false); }
  }

  return <Card title="Raise a ticket" icon="add_comment">
    <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
      <div><label className="label" htmlFor="cat">Category</label>
        <select id="cat" className="input" value={f.category} onChange={set("category")}>{CATEGORIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
      <div><label className="label" htmlFor="pri">Priority</label>
        <select id="pri" className="input" value={f.priority} onChange={set("priority")}><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select></div>
      <div className="sm:col-span-2"><label className="label" htmlFor="subj">Subject</label>
        <input id="subj" className="input" required minLength={4} maxLength={120} value={f.subject} onChange={set("subject")} placeholder="Short summary of the issue" /></div>
      <div className="sm:col-span-2"><label className="label" htmlFor="desc">Description</label>
        <textarea id="desc" className="input min-h-28" required minLength={10} maxLength={2000} value={f.description} onChange={set("description")} placeholder="What happened, and what should it be?" />
        <p className="mt-1 text-right text-xs text-subtle">{f.description.length}/2000</p></div>
      {needsDate && <div><label className="label" htmlFor="rd">Related date</label>
        <input id="rd" className="input" type="date" max={new Date().toISOString().slice(0, 10)} value={f.relatedDate} onChange={set("relatedDate")} /></div>}
      {f.category === "attendance_correction" && <p className="self-end text-sm text-muted sm:col-span-1">To fix check-in/out times directly, use <Link href="/me/attendance" className="text-brand-fg underline">a correction request</Link>.</p>}
      <div className="sm:col-span-2 flex justify-end"><button disabled={busy} className="btn btn-accent"><Icon name="send" size={18} />{busy ? "Submitting…" : "Submit ticket"}</button></div>
    </form>
  </Card>;
}
