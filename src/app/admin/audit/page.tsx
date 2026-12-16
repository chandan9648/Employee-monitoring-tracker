"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Icon } from "@/components/ui/Icon";
import { Card, Empty, ErrorBox, Modal, PageHeader, Pill, StatusBadge, roleTone } from "@/components/ui/ui";
import { Skeleton } from "@/components/ui/feedback";
import { useAdmin } from "@/components/admin/AdminShell";
import { SearchInput, TableWrap, todayLocal } from "@/components/admin/kit";
import { monitoringFetch } from "@/lib/monitoring/client";
import { fmtDT } from "@/lib/format";

type Entry = { id: string; at: number | null; action: string; category: string; actorUid: string; actorName: string | null; actorRole: string | null; targetUid: string | null; targetEmployeeId: string | null; targetName: string | null; result: string; ip: string | null; userAgent: string | null; details: Record<string, unknown> };
const CATEGORIES = ["employee", "attendance", "leave", "task", "report", "settings", "permission", "auth", "department", "support", "profile"];

export default function AuditLogs() {
  const { people, loadPeople } = useAdmin();
  const [category, setCategory] = useState("");
  const [actor, setActor] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [result, setResult] = useState("");
  const [q, setQ] = useState("");
  const [items, setItems] = useState<Entry[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [err, setErr] = useState<{ message: string; indexUrl?: string } | null>(null);
  const [more, setMore] = useState(false);
  const [open, setOpen] = useState<Entry | null>(null);
  useEffect(() => { loadPeople(); }, [loadPeople]);
  const admins = useMemo(() => (people || []).filter(p => ["super_admin", "admin", "hr"].includes(p.role)).sort((a, b) => a.name.localeCompare(b.name)), [people]);

  const load = useCallback(async (after: string | null) => {
    // Firestore allows one equality filter besides the organization here: category wins over actor.
    const qs = new URLSearchParams({ ...(category ? { category } : actor ? { actorUid: actor } : {}), ...(from && { from }), ...(to && { to }), ...(result && { result }), ...(q.trim() && { q: q.trim() }), ...(after && { cursor: after }) });
    try {
      const r = await monitoringFetch(`/api/admin/audit-logs?${qs}`, undefined, "GET");
      const list = (r.items as Entry[]).filter(i => !category || !actor || i.actorUid === actor);
      setItems(v => (after ? [...(v || []), ...list] : list)); setCursor(r.nextCursor); setErr(null);
    } catch (e) { setErr({ message: e instanceof Error ? e.message : "Couldn’t load", indexUrl: (e as { indexUrl?: string }).indexUrl }); }
  }, [category, actor, from, to, result, q]);
  useEffect(() => { setItems(null); const t = setTimeout(() => void load(null), 250); return () => clearTimeout(t); }, [load]);

  return <div className="space-y-6">
    <PageHeader title="Audit Logs" subtitle="An append-only record of sensitive actions: who did what, to whom, when, from where and with what result." />
    <div className="flex flex-wrap items-center gap-2">
      <SearchInput value={q} onChange={setQ} placeholder="Action, target or actor…" />
      <select className="input !w-auto !py-2" value={category} onChange={e => setCategory(e.target.value)} aria-label="Category"><option value="">All categories</option>{CATEGORIES.map(c => <option key={c} value={c} className="capitalize">{c}</option>)}</select>
      <select className="input !w-auto !py-2" value={actor} onChange={e => setActor(e.target.value)} aria-label="Actor"><option value="">Any actor</option>{admins.map(p => <option key={p.uid} value={p.uid}>{p.name} ({p.role.replace("_", " ")})</option>)}</select>
      <select className="input !w-auto !py-2" value={result} onChange={e => setResult(e.target.value)} aria-label="Result"><option value="">Any result</option><option value="success">Success</option><option value="failure">Failure</option><option value="denied">Denied</option></select>
      <div className="flex items-center gap-1 rounded-lg border border-line bg-surface px-2 py-1"><Icon name="date_range" size={16} className="text-subtle" />
        <input type="date" aria-label="From" max={todayLocal()} value={from} onChange={e => setFrom(e.target.value)} className="bg-transparent text-xs outline-none" /><span className="text-xs text-subtle">→</span>
        <input type="date" aria-label="To" min={from} max={todayLocal()} value={to} onChange={e => setTo(e.target.value)} className="bg-transparent text-xs outline-none" /></div>
      {(category || actor || from || to || result || q) && <button className="btn btn-ghost btn-sm" onClick={() => { setCategory(""); setActor(""); setFrom(""); setTo(""); setResult(""); setQ(""); }}>Clear</button>}
    </div>
    <Card bodyClass="p-0">
      {err ? <div className="p-4"><ErrorBox {...err} /></div> : !items ? <div className="space-y-2 p-4">{[0, 1, 2, 3, 4].map(i => <Skeleton key={i} className="h-10 w-full" />)}</div> : !items.length ? <Empty icon="policy" title="No entries match" /> :
        <TableWrap><table className="table">
          <thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Target</th><th>Result</th><th>IP</th><th /></tr></thead>
          <tbody>{items.map(i => <tr key={i.id} className="cursor-pointer" onClick={() => setOpen(i)}>
            <td className="whitespace-nowrap text-xs">{i.at ? fmtDT(i.at) : "—"}</td>
            <td><span className="font-medium">{i.actorName || i.actorUid}</span>{i.actorRole && <span className="ml-1"><Pill tone={roleTone(i.actorRole)}>{i.actorRole.replace("_", " ")}</Pill></span>}</td>
            <td><span className="font-mono text-xs">{i.action}</span></td>
            <td>{i.targetUid ? <Link href={`/admin/employees/${i.targetUid}`} onClick={e => e.stopPropagation()} className="hover:underline">{i.targetName || i.targetEmployeeId || i.targetUid}</Link> : i.targetName || "—"}</td>
            <td><StatusBadge status={i.result} /></td><td className="font-mono text-xs text-muted">{i.ip || "—"}</td>
            <td><Icon name="chevron_right" size={18} className="text-subtle" /></td>
          </tr>)}</tbody></table></TableWrap>}
      {cursor && <div className="border-t border-line p-3 text-center"><button className="btn btn-outline btn-sm" disabled={more} onClick={async () => { setMore(true); await load(cursor); setMore(false); }}>{more ? "Loading…" : "Load older"}</button></div>}
    </Card>
    {open && <Modal title={open.action} onClose={() => setOpen(null)}>
      <dl className="grid grid-cols-2 gap-3 text-sm">
        {([["Time", open.at ? fmtDT(open.at) : "—"], ["Result", <StatusBadge key="r" status={open.result} />], ["Actor", `${open.actorName || "—"}${open.actorRole ? ` (${open.actorRole})` : ""}`], ["Actor UID", <span key="u" className="break-all font-mono text-xs">{open.actorUid}</span>],
          ["Target", open.targetName || "—"], ["Target employee ID", open.targetEmployeeId || "—"], ["IP address", open.ip || "—"], ["Category", open.category]] as [string, React.ReactNode][]).map(([k, v]) => <div key={k}><dt className="text-xs text-subtle">{k}</dt><dd>{v}</dd></div>)}
      </dl>
      {open.userAgent && <p className="mt-3 break-all text-xs text-subtle">{open.userAgent}</p>}
      <p className="mb-1 mt-4 text-xs font-medium text-subtle">Details</p>
      <pre className="max-h-72 overflow-auto rounded-lg bg-surface-2 p-3 text-xs">{JSON.stringify(open.details, null, 2)}</pre>
    </Modal>}
  </div>;
}
