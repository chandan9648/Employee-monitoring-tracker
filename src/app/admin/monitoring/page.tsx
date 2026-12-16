"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { Icon } from "@/components/ui/Icon";
import { Alert, Avatar, Card, Empty, ErrorBox, Modal, PageHeader, Pill, Segmented, StatCard, StatusBadge } from "@/components/ui/ui";
import { PageSkeleton } from "@/components/ui/feedback";
import { useAdmin } from "@/components/admin/AdminShell";
import { ActivityPanel, SessionsTable } from "@/components/admin/ActivityPanel";
import { DepartmentSelect, SearchInput, SortTh, TableWrap, Tabs, sortRows } from "@/components/admin/kit";
import { useApi } from "@/lib/useApi";
import { fmtDur, fmtT } from "@/lib/format";

type Row = {
  uid: string; employeeId: string; name: string; email: string; department: string; designation: string; photo: string | null;
  status: "active" | "idle" | "on_break" | "disconnected" | "offline"; loginAt: number | null; lastHeartbeatAt: number | null; breakStartedAt: number | null; breakType: string | null;
  device: { browser?: string; os?: string; deviceType?: string } | null; module: string | null; openSessions: number; stale: boolean; visibility: string | null;
  today: { activeSeconds: number; idleSeconds: number; breakSeconds: number; leftClicks: number; rightClicks: number; doubleClicks: number; keyboardInteractions: number; scrollEvents: number; lastActivityAt: number | null; topModules: { name: string; seconds: number }[] };
};
type Overview = { totalEmployees: number; totalOnline: number; active: number; idle: number; onBreak: number; disconnected: number; offline: number; multiDevice: number };
type SortKey = "name" | "status" | "loginAt" | "lastHeartbeatAt" | "active" | "idle";
const ORDER: Record<Row["status"], number> = { active: 0, idle: 1, on_break: 2, disconnected: 3, offline: 4 };
const POLL_OPTIONS: [string, string][] = [["5", "5s"], ["10", "10s"], ["30", "30s"], ["0", "Paused"]];

export default function LiveMonitoring() {
  const [poll, setPoll] = useState("10");
  const [tab, setTab] = useState<"live" | "sessions">("live");
  const [q, setQ] = useState("");
  const [dep, setDep] = useState("");
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" }>({ key: "status", dir: "asc" });
  const [open, setOpen] = useState<Row | null>(null);
  const ms = Number(poll) * 1000 || undefined;
  const r = useApi<{ at: number; rows: Row[] }>(`/api/admin/monitoring/employees${dep ? `?department=${encodeURIComponent(dep)}` : ""}`, { refreshMs: ms });
  const o = useApi<Overview>("/api/admin/monitoring/overview", { refreshMs: ms });

  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    const list = (r.data?.rows || []).filter(x => (!status || (status === "multi" ? x.openSessions > 1 : x.status === status)) && (!t || `${x.name} ${x.email} ${x.employeeId} ${x.department}`.toLowerCase().includes(t)))
      .map(x => ({ ...x, active: x.today.activeSeconds, idle: x.today.idleSeconds, statusRank: ORDER[x.status] }));
    return sortRows(list, (sort.key === "status" ? "statusRank" : sort.key) as keyof (typeof list)[number], sort.dir);
  }, [r.data, q, status, sort]);

  if (!r.data && !o.data) return r.error ? <ErrorBox {...r.error} /> : <PageSkeleton cards={6} />;
  const c = o.data;
  return <div className="space-y-6">
    <PageHeader title="Live Monitoring" subtitle={<>Real-time sign-in and activity state. {r.data && <span className="text-subtle">Updated {fmtT(r.data.at)}{r.loading ? " · refreshing…" : ""}</span>}</>}
      actions={<div className="flex items-center gap-2"><span className="text-xs text-subtle">Refresh</span><Segmented value={poll} onChange={setPoll} options={POLL_OPTIONS} /></div>} />

    {c && <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
      <StatCard icon="wifi" tone="green" label="Online now" value={c.totalOnline} sub={`of ${c.totalEmployees} employees`} />
      <StatCard icon="bolt" tone="blue" label="Active" value={c.active} />
      <StatCard icon="hourglass_empty" tone="amber" label="Idle" value={c.idle} />
      <StatCard icon="coffee" tone="violet" label="On break" value={c.onBreak} />
      <StatCard icon="wifi_off" tone="rose" label="Disconnected" value={c.disconnected} sub="no heartbeat for 90s+" />
      <StatCard icon="devices" tone="slate" label="Multiple devices" value={c.multiDevice} />
    </div>}
    {c && c.multiDevice > 0 && <Alert tone="amber" action={<button className="btn btn-outline btn-sm" onClick={() => setStatus("multi")}>Show them</button>}>{c.multiDevice} employee{c.multiDevice > 1 ? "s are" : " is"} signed in on more than one device.</Alert>}

    <Tabs value={tab} onChange={setTab} tabs={[{ id: "live", label: "Live status", icon: "sensors" }, { id: "sessions", label: "Session history", icon: "history" }]} />

    {tab === "live" && <Card bodyClass="p-0" title="Employees" icon="groups" actions={<div className="flex flex-wrap gap-2">
      <SearchInput value={q} onChange={setQ} placeholder="Search name, ID…" />
      <DepartmentSelect value={dep} onChange={setDep} />
      <select className="input !w-auto !py-2" value={status} onChange={e => setStatus(e.target.value)} aria-label="Status">
        <option value="">All statuses</option><option value="active">Active</option><option value="idle">Idle</option><option value="on_break">On break</option><option value="disconnected">Disconnected</option><option value="offline">Offline</option><option value="multi">Multiple devices</option>
      </select></div>}>
      {r.error && <div className="p-4"><ErrorBox {...r.error} /></div>}
      {!rows.length ? <Empty icon="sensors_off" title="No employees match">Try another filter.</Empty> : <TableWrap><table className="table">
        <thead><tr>
          <SortTh k="name" label="Employee" sort={sort} setSort={setSort} /><SortTh k="status" label="Status" sort={sort} setSort={setSort} />
          <SortTh k="loginAt" label="Login" sort={sort} setSort={setSort} /><SortTh k="lastHeartbeatAt" label="Last heartbeat" sort={sort} setSort={setSort} />
          <th>Session</th><SortTh k="active" label="Active today" sort={sort} setSort={setSort} /><SortTh k="idle" label="Idle today" sort={sort} setSort={setSort} />
          <th>Break</th><th>Module</th><th>Device</th><th>Interactions today</th><th />
        </tr></thead>
        <tbody>{rows.map(x => {
          const online = x.status !== "offline";
          return <tr key={x.uid} className="cursor-pointer" onClick={() => setOpen(x)}>
            <td><div className="flex items-center gap-2.5"><Avatar name={x.name} src={x.photo} size={30} /><div className="min-w-0"><p className="truncate font-medium">{x.name}</p><p className="truncate text-xs text-subtle">{x.department || "—"} · {x.employeeId}</p></div></div></td>
            <td><div className="flex flex-wrap items-center gap-1"><StatusBadge status={x.status} />{x.openSessions > 1 && <Pill tone="amber"><Icon name="devices" size={13} />{x.openSessions}</Pill>}{x.stale && <Pill tone="rose">stale</Pill>}{online && x.visibility === "hidden" && <Pill>tab hidden</Pill>}</div></td>
            <td className="whitespace-nowrap">{online ? fmtT(x.loginAt) : "—"}</td>
            <td className="whitespace-nowrap">{x.lastHeartbeatAt ? <span title={new Date(x.lastHeartbeatAt).toLocaleString()}>{ago(x.lastHeartbeatAt, r.data?.at)}</span> : "—"}</td>
            <td className="whitespace-nowrap">{online && x.loginAt ? fmtDur(Math.max(0, ((r.data?.at || Date.now()) - x.loginAt) / 1000)) : "—"}</td>
            <td>{fmtDur(x.today.activeSeconds)}</td><td>{fmtDur(x.today.idleSeconds)}</td>
            <td className="whitespace-nowrap">{x.status === "on_break" && x.breakStartedAt ? <span className="text-violet-600 dark:text-violet-400">{x.breakType || "break"} · {fmtDur(((r.data?.at || Date.now()) - x.breakStartedAt) / 1000)}</span> : fmtDur(x.today.breakSeconds)}</td>
            <td>{online && x.module ? <Pill tone="blue">/{x.module}</Pill> : <span className="text-subtle">—</span>}</td>
            <td className="whitespace-nowrap text-xs text-muted">{x.device ? [x.device.browser, x.device.os].filter(Boolean).join(" · ") : "—"}</td>
            <td className="whitespace-nowrap text-xs text-muted" title="Left · right · double clicks · keyboard · scroll (counts only, never what was typed)">
              {x.today.leftClicks}·{x.today.rightClicks}·{x.today.doubleClicks} <Icon name="mouse" size={13} /> {x.today.keyboardInteractions} <Icon name="keyboard" size={13} /> {x.today.scrollEvents} <Icon name="swap_vert" size={13} />
            </td>
            <td><Link href={`/admin/employees/${x.uid}`} onClick={e => e.stopPropagation()} className="btn btn-ghost btn-sm" aria-label={`Open ${x.name}`}><Icon name="open_in_new" size={16} /></Link></td>
          </tr>;
        })}</tbody></table></TableWrap>}
      <p className="border-t border-line px-4 py-3 text-xs text-subtle">Click a row for its timeline. Interaction counts are totals only; typed text, passwords and form contents are never captured.</p>
    </Card>}

    {tab === "sessions" && <SessionsTable showName />}

    {open && <Modal wide title={`${open.name} · activity`} onClose={() => setOpen(null)}>
      <div className="mb-4 flex flex-wrap items-center gap-2 text-sm"><StatusBadge status={open.status} />{open.openSessions > 1 && <Pill tone="amber">{open.openSessions} devices</Pill>}
        <Link className="ml-auto text-sm font-medium text-brand-fg hover:underline" href={`/admin/employees/${open.uid}`}>Full profile →</Link></div>
      <ActivityPanel employeeId={open.employeeId} compact />
    </Modal>}
  </div>;
}

function ago(ms: number, now = Date.now()) {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  return fmtT(ms);
}
