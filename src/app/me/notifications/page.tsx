"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/ui/Icon";
import { Card, Empty, ErrorBox, PageHeader, Segmented } from "@/components/ui/ui";
import { PageSkeleton, toast } from "@/components/ui/feedback";
import { useEmployee } from "@/components/employee/EmployeeContext";
import { notifIcon } from "@/components/employee/meta";
import { api, useApi } from "@/lib/useApi";
import type { AppNotification } from "@/types/employee";

type Resp = { notifications: AppNotification[]; unread: number };

function when(ms: number | null) {
  if (!ms) return "";
  const s = (Date.now() - ms) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(ms).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
}
const dayGroup = (ms: number | null) => {
  if (!ms) return "Earlier";
  const d = new Date(ms).toDateString(), t = new Date();
  if (d === t.toDateString()) return "Today";
  t.setDate(t.getDate() - 1);
  return d === t.toDateString() ? "Yesterday" : new Date(ms).toLocaleDateString([], { day: "numeric", month: "long" });
};

export default function NotificationsPage() {
  const router = useRouter();
  const { refreshUnread } = useEmployee();
  const r = useApi<Resp>("/api/employee/notifications");
  const [filter, setFilter] = useState<"all" | "unread">("all");
  const [perm, setPerm] = useState<NotificationPermission | "unsupported">("default");
  useEffect(() => { setPerm(typeof Notification === "undefined" ? "unsupported" : Notification.permission); }, []);
  useEffect(() => { if (r.data) refreshUnread(); }, [r.data, refreshUnread]);

  if (!r.data) return r.error ? <ErrorBox {...r.error} /> : <PageSkeleton cards={0} />;
  const list = r.data.notifications.filter(n => filter === "all" || !n.read);
  const groups = list.reduce<Record<string, AppNotification[]>>((g, n) => { (g[dayGroup(n.createdAt)] ||= []).push(n); return g; }, {});

  async function setRead(n: AppNotification, read: boolean) {
    r.setData(d => d && ({ ...d, notifications: d.notifications.map(x => x.id === n.id ? { ...x, read } : x), unread: d.unread + (read ? -1 : 1) }));
    try { await api.patch(`/api/employee/notifications/${n.id}`, { read }); refreshUnread(); }
    catch (e) { toast.error("Couldn’t update", e instanceof Error ? e.message : undefined); void r.reload(); }
  }
  async function markAll() {
    try { const x = await api.patch("/api/employee/notifications", {}); toast.success(`Marked ${x.updated} as read`); void r.reload(); refreshUnread(); }
    catch (e) { toast.error("Couldn’t update", e instanceof Error ? e.message : undefined); }
  }
  async function open(n: AppNotification) {
    if (!n.read) void setRead(n, true);
    if (n.link) router.push(n.link);
  }
  async function enableDesktop() {
    const p = await Notification.requestPermission(); setPerm(p);
    if (p === "granted") toast.success("Desktop alerts on", "Idle and break reminders will show even when this tab is in the background.");
  }

  return <div className="space-y-6">
    <PageHeader title="Notifications" subtitle={r.data.unread ? `${r.data.unread} unread` : "You’re all caught up"}
      actions={<>
        {perm === "default" && <button onClick={() => void enableDesktop()} className="btn btn-outline"><Icon name="desktop_windows" size={18} />Enable desktop alerts</button>}
        <button onClick={() => void markAll()} disabled={!r.data.unread} className="btn btn-accent"><Icon name="done_all" size={18} />Mark all as read</button>
      </>} />
    <Card bodyClass="p-0" actions={<Segmented value={filter} onChange={setFilter} options={[["all", `All (${r.data.notifications.length})`], ["unread", `Unread (${r.data.unread})`]]} />} title="Inbox" icon="inbox">
      {!list.length ? <Empty icon="notifications_off" title={filter === "unread" ? "No unread notifications" : "No notifications yet"}>Sign-ins, reminders, task and leave updates appear here.</Empty>
        : Object.entries(groups).map(([g, items]) => <div key={g}>
          <p className="border-b border-line bg-surface-2 px-5 py-1.5 text-xs font-medium uppercase tracking-wide text-subtle">{g}</p>
          <ul className="divide-y divide-line">{items.map(n => <li key={n.id} className={`group flex items-start gap-3 px-5 py-3.5 transition hover:bg-surface-2 ${n.read ? "" : "bg-accent-soft/40"}`}>
            <span className={`mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-full ${n.read ? "bg-surface-2 text-subtle" : "bg-accent-soft text-accent-fg"}`}><Icon name={notifIcon(n.type)} size={20} /></span>
            <button onClick={() => void open(n)} className="min-w-0 flex-1 text-left">
              <p className={`text-sm ${n.read ? "" : "font-semibold"}`}>{n.title}{!n.read && <span className="ml-2 inline-block h-2 w-2 rounded-full bg-accent align-middle" aria-label="unread" />}</p>
              <p className="text-sm text-muted">{n.body}</p>
              <p className="mt-0.5 text-xs text-subtle">{when(n.createdAt)}</p>
            </button>
            <button onClick={() => void setRead(n, !n.read)} className="btn btn-ghost btn-sm opacity-70 group-hover:opacity-100" title={n.read ? "Mark as unread" : "Mark as read"} aria-label={n.read ? "Mark as unread" : "Mark as read"}>
              <Icon name={n.read ? "mark_email_unread" : "mark_email_read"} size={18} /></button>
          </li>)}</ul>
        </div>)}
    </Card>
  </div>;
}
