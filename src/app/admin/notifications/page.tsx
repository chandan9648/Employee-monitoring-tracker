"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Icon } from "@/components/ui/Icon";
import { Card, Empty, ErrorBox, PageHeader, Segmented } from "@/components/ui/ui";
import { Skeleton, toast } from "@/components/ui/feedback";
import { useAdmin } from "@/components/admin/AdminShell";
import { api } from "@/lib/useApi";
import { monitoringFetch } from "@/lib/monitoring/client";
import { fmtDT } from "@/lib/format";

type N = { id: string; type: string; title: string; body: string; link: string | null; employeeName: string | null; createdAt: number | null; read: boolean };
const TYPES: Record<string, [string, string]> = {
  login: ["Login", "login"], logout: ["Logout", "logout"], late: ["Late arrival", "alarm"], absent: ["Absence", "person_off"], idle: ["Excessive idle", "hourglass_empty"],
  breakExceeded: ["Break exceeded", "coffee"], disconnected: ["Disconnected", "wifi_off"], overdueTask: ["Overdue task", "event_busy"],
  leaveRequest: ["Leave request", "beach_access"], correctionRequest: ["Correction request", "rule"], security: ["Security", "shield"]
};
const TONE: Record<string, string> = { security: "bg-rose-500/15 text-rose-600 dark:text-rose-400", absent: "bg-rose-500/15 text-rose-600 dark:text-rose-400", late: "bg-amber-500/15 text-amber-600 dark:text-amber-400", idle: "bg-amber-500/15 text-amber-600 dark:text-amber-400", breakExceeded: "bg-amber-500/15 text-amber-600 dark:text-amber-400", disconnected: "bg-amber-500/15 text-amber-600 dark:text-amber-400", overdueTask: "bg-rose-500/15 text-rose-600 dark:text-rose-400" };

export default function AdminNotifications() {
  const { refreshUnread, can } = useAdmin();
  const [items, setItems] = useState<N[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [err, setErr] = useState<{ message: string; indexUrl?: string } | null>(null);
  const [show, setShow] = useState<"all" | "unread">("all");
  const [type, setType] = useState("");
  const [more, setMore] = useState(false);

  const load = useCallback(async (after: string | null) => {
    const qs = new URLSearchParams({ ...(after && { cursor: after }), ...(type && { type }), ...(show === "unread" && { unread: "1" }) });
    try {
      const r = await monitoringFetch(`/api/admin/notifications?${qs}`, undefined, "GET");
      setItems(v => (after ? [...(v || []), ...r.items] : r.items)); setCursor(r.nextCursor); setErr(null);
    } catch (e) { setErr({ message: e instanceof Error ? e.message : "Couldn’t load", indexUrl: (e as { indexUrl?: string }).indexUrl }); }
  }, [type, show]);
  useEffect(() => { setItems(null); void load(null); }, [load]);

  async function toggle(n: N) {
    setItems(v => v?.map(x => (x.id === n.id ? { ...x, read: !n.read } : x)) || v);
    try { await api.patch(`/api/admin/notifications/${n.id}`, { read: !n.read }); refreshUnread(); }
    catch (x) { setItems(v => v?.map(x2 => (x2.id === n.id ? n : x2)) || v); toast.error("Couldn’t update", x instanceof Error ? x.message : undefined); }
  }
  async function markAll() {
    try { const r = await api.patch("/api/admin/notifications", {}); toast.success("All caught up", `${r.updated} marked as read`); refreshUnread(); setItems(v => v?.map(x => ({ ...x, read: true })) || v); }
    catch (x) { toast.error("Couldn’t update", x instanceof Error ? x.message : undefined); }
  }
  async function loadMore() { setMore(true); await load(cursor); setMore(false); }

  return <div className="space-y-6">
    <PageHeader title="Notifications" subtitle="Alerts about attendance, activity, breaks, tasks, requests and security."
      actions={<div className="flex flex-wrap gap-2">
        {can("settings.manage") && <Link href="/admin/settings?tab=notifications" className="btn btn-outline"><Icon name="tune" size={18} />Preferences</Link>}
        <button className="btn btn-primary" onClick={() => void markAll()}><Icon name="done_all" size={18} />Mark all read</button></div>} />
    <div className="flex flex-wrap items-center gap-2">
      <Segmented value={show} onChange={setShow} options={[["all", "All"], ["unread", "Unread"]]} />
      <select className="input !w-auto !py-2" value={type} onChange={e => setType(e.target.value)} aria-label="Type"><option value="">All types</option>{Object.entries(TYPES).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select>
    </div>
    <Card bodyClass="p-0">
      {err ? <div className="p-4"><ErrorBox {...err} /></div> : !items ? <div className="space-y-2 p-4">{[0, 1, 2, 3].map(i => <Skeleton key={i} className="h-14 w-full" />)}</div> : !items.length ? <Empty icon="notifications_off" title={show === "unread" ? "No unread notifications" : "No notifications"} /> :
        <ul className="divide-y divide-line">{items.map(n => { const [label, icon] = TYPES[n.type] || ["Notice", "notifications"]; return <li key={n.id} className={`flex items-start gap-3 px-4 py-3 ${n.read ? "" : "bg-brand/5"}`}>
          <span className={`mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-full ${TONE[n.type] || "bg-blue-500/15 text-blue-600 dark:text-blue-400"}`}><Icon name={icon} size={18} /></span>
          <div className="min-w-0 flex-1">
            <p className={`text-sm ${n.read ? "" : "font-semibold"}`}>{n.title}</p>
            {n.body && <p className="mt-0.5 text-sm text-muted">{n.body}</p>}
            <p className="mt-1 text-xs text-subtle">{label} · {n.createdAt ? fmtDT(n.createdAt) : "—"}{n.link && <> · <Link href={n.link} className="font-medium text-brand-fg hover:underline" onClick={() => { if (!n.read) void toggle(n); }}>Open</Link></>}</p>
          </div>
          <button className="btn btn-ghost btn-sm" onClick={() => void toggle(n)} aria-label={n.read ? "Mark as unread" : "Mark as read"} title={n.read ? "Mark as unread" : "Mark as read"}><Icon name={n.read ? "mark_email_unread" : "drafts"} size={18} /></button>
        </li>; })}</ul>}
      {cursor && <div className="border-t border-line p-3 text-center"><button className="btn btn-outline btn-sm" disabled={more} onClick={() => void loadMore()}>{more ? "Loading…" : "Load older"}</button></div>}
    </Card>
  </div>;
}
