"use client";
import { useMemo, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { Card, Empty, ErrorBox, Segmented, StatusBadge } from "@/components/ui/ui";
import { Skeleton } from "@/components/ui/feedback";
import { ActivityChart } from "@/components/charts/Charts";
import { Pagination, RangeFilter, TableWrap, todayLocal, useRange } from "@/components/admin/kit";
import { useApi } from "@/lib/useApi";
import { fmtDT, fmtDur, fmtN, fmtT } from "@/lib/format";
import { monitoringFetch } from "@/lib/monitoring/client";

type Batch = { t: number; end: number; active: number; idle: number; leftClicks: number; rightClicks: number; doubleClicks: number; keys: number; scrolls: number; visibility: string; module: string };
type Act = {
  employee: { uid: string; employeeId: string; name: string }; date: string; hour: number; hourStartMs: number;
  totals: { activeSeconds: number; idleSeconds: number; hiddenSeconds: number; breakSeconds: number; leftClicks: number; rightClicks: number; doubleClicks: number; keyboardInteractions: number; scrollEvents: number; batches: number; firstActivityAt: number | null; lastActivityAt: number | null };
  hours: { hour: number; active: number; idle: number; clicks: number; keys: number }[];
  modules: { name: string; activeSeconds: number }[]; timeline: Batch[]; timelineError: { error: string; indexUrl?: string } | null;
};

/**
 * One employee's activity for a day: counters (counts only — never content), hourly active/idle chart, CRM module
 * use and the raw 5–10 s interval timeline for a chosen hour. Refreshes every 15 s while showing today.
 */
export function ActivityPanel({ employeeId, compact = false }: { employeeId: string; compact?: boolean }) {
  const [date, setDate] = useState(todayLocal());
  const [hour, setHour] = useState<number | null>(null);
  const isToday = date === todayLocal();
  const r = useApi<Act>(`/api/admin/monitoring/activity?employeeId=${encodeURIComponent(employeeId)}&date=${date}${hour !== null ? `&hour=${hour}` : ""}`, { refreshMs: isToday ? 15_000 : undefined });
  const d = r.data;
  return <div className="space-y-4">
    <div className="flex flex-wrap items-center gap-2">
      <label className="flex items-center gap-2 text-sm text-muted">Day <input type="date" className="input !w-auto !py-1.5" max={todayLocal()} value={date} onChange={e => { setDate(e.target.value || todayLocal()); setHour(null); }} /></label>
      {isToday && <span className="inline-flex items-center gap-1 text-xs text-subtle"><span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />Live · refreshes every 15 s</span>}
    </div>
    {r.error ? <ErrorBox {...r.error} /> : !d ? <Skeleton className="h-64 w-full" /> : <>
      <div className={`grid gap-3 ${compact ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-2 sm:grid-cols-4 xl:grid-cols-8"}`}>
        {([["Active", fmtDur(d.totals.activeSeconds), "bolt"], ["Idle", fmtDur(d.totals.idleSeconds), "hourglass_empty"], ["Break", fmtDur(d.totals.breakSeconds), "coffee"], ["Tab hidden", fmtDur(d.totals.hiddenSeconds), "visibility_off"],
          ["Left clicks", fmtN(d.totals.leftClicks), "left_click"], ["Right clicks", fmtN(d.totals.rightClicks), "right_click"], ["Double clicks", fmtN(d.totals.doubleClicks), "ads_click"], ["Keyboard", fmtN(d.totals.keyboardInteractions), "keyboard"],
          ["Scroll events", fmtN(d.totals.scrollEvents), "swap_vert"], ["First activity", fmtT(d.totals.firstActivityAt), "login"], ["Last activity", fmtT(d.totals.lastActivityAt), "update"], ["Intervals", fmtN(d.totals.batches), "timeline"]] as const)
          .slice(0, compact ? 8 : 12).map(([l, v, i]) => <div key={l} className="rounded-xl border border-line bg-surface p-3"><p className="flex items-center gap-1.5 text-xs text-subtle"><Icon name={i} size={15} />{l}</p><p className="mt-1 font-semibold">{v}</p></div>)}
      </div>
      <p className="text-xs text-subtle">Counts only: no typed text, key values, screenshots or page contents are recorded. Interaction counts are context, not a productivity measure.</p>
      <div className={`grid gap-4 ${compact ? "" : "xl:grid-cols-3"}`}>
        <Card title="Active vs idle by hour" icon="bar_chart" className={compact ? "" : "xl:col-span-2"}>
          {d.hours.some(h => h.active + h.idle) ? <ActivityChart hourly height={220} series={d.hours.map(h => ({ label: `${String(h.hour).padStart(2, "0")}:00`, active: h.active, idle: h.idle }))} /> : <Empty icon="bar_chart" title="No activity this day" />}
        </Card>
        {!compact && <Card title="CRM modules" icon="apps">
          {!d.modules.length ? <Empty icon="apps" title="No module data" /> : <ul className="space-y-2.5">{d.modules.slice(0, 8).map(m => {
            const max = d.modules[0].activeSeconds || 1;
            return <li key={m.name}><div className="flex justify-between text-sm"><span className="truncate">/{m.name}</span><span className="text-muted">{fmtDur(m.activeSeconds)}</span></div>
              <div className="mt-1 h-1.5 rounded-full bg-surface-2"><div className="h-full rounded-full bg-brand" style={{ width: `${(m.activeSeconds / max) * 100}%` }} /></div></li>;
          })}</ul>}
        </Card>}
      </div>
      <Timeline d={d} loading={r.loading} onHour={setHour} />
    </>}
  </div>;
}

function Timeline({ d, loading, onHour }: { d: Act; loading: boolean; onHour: (h: number) => void }) {
  const [view, setView] = useState<"strip" | "list">("strip");
  const [hover, setHover] = useState<Batch | null>(null);
  // 360 ten-second cells; with 5-second reporting two samples share a cell and are summed.
  const cells = useMemo(() => {
    const out: (Batch | null)[] = Array(360).fill(null);
    for (const b of d.timeline) {
      const i = Math.floor((b.t - d.hourStartMs) / 10_000);
      if (i < 0 || i >= 360) continue;
      const c = out[i];
      out[i] = c ? { ...c, end: b.end, active: c.active + b.active, idle: c.idle + b.idle, leftClicks: c.leftClicks + b.leftClicks, rightClicks: c.rightClicks + b.rightClicks, doubleClicks: c.doubleClicks + b.doubleClicks, keys: c.keys + b.keys, scrolls: c.scrolls + b.scrolls } : b;
    }
    return out;
  }, [d.timeline, d.hourStartMs]);
  const opts = d.hours.filter(h => h.active + h.idle > 0).map(h => h.hour);
  const hours = opts.includes(d.hour) ? opts : [...opts, d.hour].sort((a, b) => a - b);
  const color = (b: Batch | null) => !b ? "var(--surface-2)" : b.visibility === "hidden" ? "var(--subtle)" : b.active >= b.idle ? "var(--chart-1)" : "var(--chart-2)";
  return <Card title="Live activity timeline · 5–10 s intervals" icon="timeline"
    actions={<div className="flex flex-wrap items-center gap-2">
      <select className="input !w-auto !py-1.5" value={d.hour} onChange={e => onHour(Number(e.target.value))} aria-label="Hour">
        {hours.map(h => <option key={h} value={h}>{String(h).padStart(2, "0")}:00 – {String(h + 1).padStart(2, "0")}:00</option>)}
      </select>
      <Segmented value={view} onChange={setView} options={[["strip", "Timeline"], ["list", "Table"]]} />
    </div>}>
    {d.timelineError ? <ErrorBox message={d.timelineError.error} indexUrl={d.timelineError.indexUrl} />
      : loading && !d.timeline.length ? <Skeleton className="h-24 w-full" />
      : !d.timeline.length ? <Empty icon="timeline" title="No samples in this hour">Pick another hour.</Empty>
      : view === "strip" ? <>
        <div className="grid gap-[2px]" style={{ gridTemplateColumns: "repeat(60, minmax(0, 1fr))" }} onMouseLeave={() => setHover(null)}>
          {cells.map((b, i) => <div key={i} onMouseEnter={() => setHover(b)} className="h-4 rounded-[2px] sm:h-5" style={{ background: color(b), opacity: b ? 1 : 0.6 }} title={b ? `${fmtT(b.t)} · ${b.active}s active, ${b.idle}s idle` : undefined} />)}
        </div>
        <div className="mt-1 flex justify-between text-[11px] text-subtle"><span>:00</span><span>:10</span><span>:20</span><span>:30</span><span>:40</span><span>:50</span><span>:60</span></div>
        <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-muted">
          {[["var(--chart-1)", "Mostly active"], ["var(--chart-2)", "Mostly idle"], ["var(--subtle)", "App in background"], ["var(--surface-2)", "No data (break / signed out)"]].map(([c, l]) =>
            <span key={l} className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm" style={{ background: c }} />{l}</span>)}
        </div>
        <div className="mt-3 min-h-10 rounded-lg bg-surface-2 px-3 py-2 text-xs text-muted" aria-live="polite">
          {hover ? <>{new Date(hover.t).toLocaleTimeString()} – {new Date(hover.end).toLocaleTimeString()} · <b className="text-fg">{hover.active}s active</b>, {hover.idle}s idle · L {hover.leftClicks} / R {hover.rightClicks} / dbl {hover.doubleClicks} clicks · {hover.keys} keys · {hover.scrolls} scrolls · /{hover.module} · {hover.visibility}</>
            : "Hover over a cell to see that interval."}
        </div>
      </> : <div className="-mx-5 -mb-5 max-h-96 overflow-auto"><table className="table">
        <thead className="sticky top-0 bg-surface"><tr><th>Time</th><th>Active</th><th>Idle</th><th>Left</th><th>Right</th><th>Double</th><th>Keys</th><th>Scrolls</th><th>Visibility</th><th>Module</th></tr></thead>
        <tbody>{[...d.timeline].reverse().map(b => <tr key={b.t}><td className="whitespace-nowrap font-mono text-xs">{new Date(b.t).toLocaleTimeString()}</td>
          <td>{b.active}s</td><td>{b.idle}s</td><td>{b.leftClicks}</td><td>{b.rightClicks}</td><td>{b.doubleClicks}</td><td>{b.keys}</td><td>{b.scrolls}</td>
          <td><span className="inline-flex items-center gap-1 text-xs"><Icon name={b.visibility === "hidden" ? "visibility_off" : "visibility"} size={14} />{b.visibility}</span></td><td>/{b.module}</td></tr>)}</tbody>
      </table></div>}
  </Card>;
}

export type SessionRow = {
  id: string; uid: string | null; employeeId: string; name: string; department: string; status: string; open: boolean; stale: boolean;
  loginAt: number | null; logoutAt: number | null; lastHeartbeatAt: number | null; logoutReason: string | null; device: { browser?: string; os?: string; deviceType?: string } | null;
  module: string | null; activeSeconds: number; idleSeconds: number; breakSeconds: number; clicks: number; keys: number; scrolls: number;
};

/** Session history with range/status filters and cursor-based "load more". Pass employeeId to scope to one person. */
export function SessionsTable({ employeeId, showName = true }: { employeeId?: string; showName?: boolean }) {
  const range = useRange("7d");
  const [status, setStatus] = useState("");
  const [extra, setExtra] = useState<SessionRow[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const base = `/api/admin/monitoring/sessions?${range.qs}${employeeId ? `&employeeId=${encodeURIComponent(employeeId)}` : ""}${status ? `&status=${status}` : ""}`;
  const r = useApi<{ sessions: SessionRow[]; nextCursor: string | null }>(base);
  const [page, setPage] = useState(1);
  const rows = useMemo(() => [...(r.data?.sessions || []), ...extra], [r.data, extra]);
  const next = cursor === null ? r.data?.nextCursor : cursor;
  async function loadMore() {
    if (!next) return;
    setMore(true);
    try { const x = await monitoringFetch(`${base}&cursor=${next}`, undefined, "GET"); setExtra(e => [...e, ...x.sessions]); setCursor(x.nextCursor || ""); }
    finally { setMore(false); }
  }
  const reset = () => { setExtra([]); setCursor(null); setPage(1); };
  const size = 25, pages = Math.max(1, Math.ceil(rows.length / size));
  return <Card title="Session history" icon="history" bodyClass="p-0" actions={<div className="flex flex-wrap items-center gap-2">
    <RangeFilter r={{ ...range, setPreset: p => { reset(); range.setPreset(p); }, setFrom: v => { reset(); range.setFrom(v); }, setTo: v => { reset(); range.setTo(v); } }} />
    <select className="input !w-auto !py-1.5" value={status} onChange={e => { reset(); setStatus(e.target.value); }} aria-label="Session status">
      <option value="">All sessions</option><option value="open">Online now</option><option value="ended">Ended</option><option value="disconnected">Disconnected / stale</option>
    </select>
  </div>}>
    {r.error ? <div className="p-4"><ErrorBox {...r.error} /></div> : !r.data ? <div className="p-4"><Skeleton className="h-40 w-full" /></div>
      : !rows.length ? <Empty icon="history" title="No sessions in this range" />
      : <TableWrap><table className="table">
        <thead><tr>{showName && <th>Employee</th>}<th>Status</th><th>Login</th><th>Logout / last seen</th><th>Duration</th><th>Active</th><th>Idle</th><th>Break</th><th>Clicks</th><th>Keys</th><th>Device</th></tr></thead>
        <tbody>{rows.slice((page - 1) * size, page * size).map(s => {
          const end = s.logoutAt || s.lastHeartbeatAt;
          return <tr key={s.id}>
            {showName && <td className="font-medium">{s.uid ? <a href={`/admin/employees/${s.uid}`} className="hover:underline">{s.name}</a> : s.name}</td>}
            <td><StatusBadge status={s.status} />{s.logoutReason && !s.open && <span className="ml-1 text-xs text-subtle">{s.logoutReason.replace(/_/g, " ")}</span>}</td>
            <td className="whitespace-nowrap">{fmtDT(s.loginAt)}</td>
            <td className="whitespace-nowrap">{fmtDT(end)}</td>
            <td>{s.loginAt && end ? fmtDur((end - s.loginAt) / 1000) : "—"}</td>
            <td>{fmtDur(s.activeSeconds)}</td><td>{fmtDur(s.idleSeconds)}</td><td>{fmtDur(s.breakSeconds)}</td><td>{fmtN(s.clicks)}</td><td>{fmtN(s.keys)}</td>
            <td className="whitespace-nowrap text-xs text-muted"><Icon name={s.device?.deviceType === "mobile" ? "smartphone" : s.device?.deviceType === "tablet" ? "tablet" : "computer"} size={15} /> {[s.device?.browser, s.device?.os].filter(Boolean).join(" / ") || "—"}</td>
          </tr>;
        })}</tbody>
      </table></TableWrap>}
    {rows.length > 0 && <Pagination page={Math.min(page, pages)} pages={pages} total={rows.length} onPage={setPage} label="sessions loaded" />}
    {next && <div className="border-t border-line p-3 text-center"><button className="btn btn-outline btn-sm" disabled={more} onClick={() => void loadMore()}>{more ? "Loading…" : "Load older sessions"}</button></div>}
  </Card>;
}
