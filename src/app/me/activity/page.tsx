"use client";
import { useMemo, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { Card, Empty, ErrorBox, PageHeader, Segmented, StatCard, StatusBadge } from "@/components/ui/ui";
import { PageSkeleton, Skeleton } from "@/components/ui/feedback";
import { StackedBars } from "@/components/employee/EmployeeCharts";
import { sessionStatus } from "@/components/reports/ActivityReport";
import { useApi } from "@/lib/useApi";
import { fmtDT, fmtDur, fmtN, fmtT, pct } from "@/lib/format";
import type { SessionRow } from "@/types/api";

type Batch = { t: number; end: number; active: number; idle: number; leftClicks: number; rightClicks: number; doubleClicks: number; keys: number; scrolls: number; visibility: string; module: string };
type Resp = {
  date: string; hour: number; hourStartMs: number; timezone: string;
  totals: { activeSeconds: number; idleSeconds: number; hiddenSeconds: number; breakSeconds: number; leftClicks: number; rightClicks: number; doubleClicks: number; keyboardInteractions: number; scrollEvents: number; batches: number; firstActivityAt: number | null; lastActivityAt: number | null };
  hours: { hour: number; active: number; idle: number; clicks: number; keys: number }[];
  modules: { name: string; activeSeconds: number }[];
  timeline: Batch[]; timelineError: { error: string; indexUrl?: string } | null;
};
const todayLocal = () => new Date().toLocaleDateString("en-CA");

export default function ActivityPage() {
  const [date, setDate] = useState("");
  const [hour, setHour] = useState<number | null>(null);
  const qs = new URLSearchParams({ ...(date ? { date } : {}), ...(hour != null ? { hour: String(hour) } : {}) }).toString();
  const r = useApi<Resp>(`/api/employee/activity${qs ? `?${qs}` : ""}`, { refreshMs: date ? 0 : 60_000 });
  const s = useApi<{ sessions: SessionRow[]; sessionsError: { error: string; indexUrl?: string } | null }>("/api/employee/sessions?preset=7d");
  const d = r.data;

  if (!d) return r.error ? <ErrorBox {...r.error} /> : <PageSkeleton />;
  const t = d.totals;
  const tracked = t.activeSeconds + t.idleSeconds;
  const clicks = t.leftClicks + t.rightClicks + t.doubleClicks;
  const activeHours = d.hours.filter(h => h.active + h.idle > 0);

  return <div className="space-y-6">
    <PageHeader title="My Activity" subtitle={`Your own activity on ${d.date} (${d.timezone}). Only counts are stored — never what you type, click on, or other websites.`}
      actions={<input type="date" className="input !w-auto" value={date || d.date} max={todayLocal()} onChange={e => { setDate(e.target.value); setHour(null); }} aria-label="Date" />} />

    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <StatCard icon="bolt" tone="blue" label="Active time" value={fmtDur(t.activeSeconds)} sub={tracked ? `${pct(t.activeSeconds, tracked)}% of tracked time` : "No activity"} />
      <StatCard icon="hourglass_empty" tone="amber" label="Idle time" value={fmtDur(t.idleSeconds)} sub="No input for 1+ minute" />
      <StatCard icon="visibility_off" tone="slate" label="Browser hidden" value={fmtDur(t.hiddenSeconds)} sub={tracked ? `App tab in background ${pct(t.hiddenSeconds, tracked)}% of the time` : "—"} />
      <StatCard icon="schedule" tone="green" label="First / last activity" value={`${fmtT(t.firstActivityAt)} – ${fmtT(t.lastActivityAt)}`} sub={`${fmtN(t.batches)} ten-second samples`} />
      <StatCard icon="ads_click" tone="blue" label="Mouse clicks" value={fmtN(clicks)} sub={`Left ${fmtN(t.leftClicks)} · Right ${fmtN(t.rightClicks)} · Double ${fmtN(t.doubleClicks)}`} />
      <StatCard icon="keyboard" tone="violet" label="Keyboard interactions" value={fmtN(t.keyboardInteractions)} sub="Count of key presses only" />
      <StatCard icon="swipe_vertical" tone="slate" label="Scroll events" value={fmtN(t.scrollEvents)} />
      <StatCard icon="coffee" tone="violet" label="Breaks" value={fmtDur(t.breakSeconds)} sub="Not counted as active or idle" />
    </div>

    <Card title="Active vs idle by hour" icon="bar_chart">
      {activeHours.length ? <StackedBars ariaLabel="Active and idle minutes per hour" labels={d.hours.map(h => `${String(h.hour).padStart(2, "0")}:00`)} format={v => `${Math.round(v)}m`}
        series={[{ label: "Active", slot: 1, data: d.hours.map(h => Math.round(h.active / 6) / 10) }, { label: "Idle", slot: 2, data: d.hours.map(h => Math.round(h.idle / 6) / 10) }]} />
        : <Empty icon="monitoring" title="No activity recorded on this day" />}
    </Card>

    <Timeline d={d} loading={r.loading} onHour={setHour} />

    <div className="grid gap-6 xl:grid-cols-3">
      <Card title="CRM module usage" icon="apps">
        {d.modules.length ? <ul className="space-y-3">{d.modules.map(m => <li key={m.name}>
          <div className="mb-1 flex justify-between text-sm"><span className="font-medium">/{m.name}</span><span className="text-muted">{fmtDur(m.activeSeconds)} · {pct(m.activeSeconds, t.activeSeconds)}%</span></div>
          <div className="h-2 overflow-hidden rounded-full bg-surface-2"><div className="h-full rounded-full" style={{ width: `${pct(m.activeSeconds, t.activeSeconds)}%`, background: "var(--chart-1)" }} /></div>
        </li>)}</ul> : <p className="text-sm text-muted">No module usage recorded.</p>}
      </Card>
      <Card title="Session history (7 days)" icon="history" className="xl:col-span-2" bodyClass="p-0">
        {!s.data ? <div className="space-y-2 p-5">{[0, 1, 2].map(i => <Skeleton key={i} className="h-8 w-full" />)}</div>
          : s.data.sessionsError ? <div className="p-5"><ErrorBox message={s.data.sessionsError.error} indexUrl={s.data.sessionsError.indexUrl} /></div>
          : s.data.sessions.length ? <div className="max-h-96 overflow-auto"><table className="table">
            <thead className="sticky top-0 bg-surface"><tr><th>Sign in</th><th>Sign out</th><th>Duration</th><th>Status</th><th>Active</th><th>Break</th><th>Device</th></tr></thead>
            <tbody>{s.data.sessions.map(x => { const end = x.logoutAt || x.lastHeartbeatAt; return <tr key={x.id}>
              <td className="whitespace-nowrap">{fmtDT(x.loginAt)}</td>
              <td className="whitespace-nowrap text-muted">{fmtDT(end)}{x.logoutReason === "connection_lost" && <span className="ml-1 text-xs text-subtle">(disconnected)</span>}</td>
              <td>{x.loginAt && end ? fmtDur((end - x.loginAt) / 1000) : "—"}</td><td><StatusBadge status={sessionStatus(x)} /></td>
              <td>{fmtDur(x.totalActiveSeconds)}</td><td>{fmtDur(x.totalBreakSeconds)}</td>
              <td className="whitespace-nowrap text-muted">{[x.device?.browser, x.device?.os].filter(Boolean).join(" · ") || "—"}</td>
            </tr>; })}</tbody>
          </table></div> : <Empty icon="history" title="No sessions in the last 7 days" />}
      </Card>
    </div>
  </div>;
}

/** One hour as 360 ten-second cells: active, idle, tab hidden or no data. */
function Timeline({ d, loading, onHour }: { d: Resp; loading: boolean; onHour: (h: number) => void }) {
  const [view, setView] = useState<"strip" | "list">("strip");
  const [hover, setHover] = useState<Batch | null>(null);
  const hourStart = d.hourStartMs;
  const cells = useMemo(() => {
    const out: (Batch | null)[] = Array(360).fill(null);
    for (const b of d.timeline) { const i = Math.floor(((b.t - hourStart) / 1000) / 10); if (i >= 0 && i < 360) out[i] = b; }
    return out;
  }, [d.timeline, hourStart]);
  const options = d.hours.filter(h => h.active + h.idle > 0).map(h => h.hour);
  const hours = options.includes(d.hour) ? options : [...options, d.hour].sort((a, b) => a - b);
  const color = (b: Batch | null) => !b ? "var(--surface-2)" : b.visibility === "hidden" ? "var(--subtle)" : b.active >= b.idle ? "var(--chart-1)" : "var(--chart-2)";

  return <Card title="Activity timeline · 10-second intervals" icon="timeline"
    actions={<div className="flex flex-wrap items-center gap-2">
      <select className="input !w-auto !py-1.5" value={d.hour} onChange={e => onHour(Number(e.target.value))} aria-label="Hour">
        {hours.map(h => <option key={h} value={h}>{String(h).padStart(2, "0")}:00 – {String(h + 1).padStart(2, "0")}:00</option>)}
      </select>
      <Segmented value={view} onChange={setView} options={[["strip", "Timeline"], ["list", "Table"]]} />
    </div>}>
    {d.timelineError ? <ErrorBox message={d.timelineError.error} indexUrl={d.timelineError.indexUrl} />
      : loading && !d.timeline.length ? <Skeleton className="h-24 w-full" />
      : !d.timeline.length ? <Empty icon="timeline" title="No samples in this hour">Pick another hour from the list.</Empty>
      : view === "strip" ? <>
        <div className="grid gap-[2px]" style={{ gridTemplateColumns: "repeat(60, minmax(0, 1fr))" }} onMouseLeave={() => setHover(null)}>
          {cells.map((b, i) => <div key={i} onMouseEnter={() => setHover(b)} className="h-4 rounded-[2px] sm:h-5" style={{ background: color(b), opacity: b ? 1 : 0.6 }}
            title={b ? `${fmtT(b.t)} · ${b.active}s active, ${b.idle}s idle` : undefined} />)}
        </div>
        <div className="mt-1 flex justify-between text-[11px] text-subtle"><span>:00</span><span>:10</span><span>:20</span><span>:30</span><span>:40</span><span>:50</span><span>:60</span></div>
        <div className="mt-4 flex flex-wrap items-center gap-4 text-xs text-muted">
          {[["var(--chart-1)", "Mostly active"], ["var(--chart-2)", "Mostly idle"], ["var(--subtle)", "App in background"], ["var(--surface-2)", "No data (break / signed out)"]].map(([c, l]) =>
            <span key={l} className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm" style={{ background: c }} />{l}</span>)}
        </div>
        <div className="mt-3 min-h-10 rounded-lg bg-surface-2 px-3 py-2 text-xs text-muted">
          {hover ? <>{new Date(hover.t).toLocaleTimeString()} – {new Date(hover.end).toLocaleTimeString()} · <b className="text-fg">{hover.active}s active</b>, {hover.idle}s idle · {hover.leftClicks + hover.rightClicks + hover.doubleClicks} clicks · {hover.keys} keys · {hover.scrolls} scrolls · /{hover.module} · {hover.visibility}</>
            : "Hover over a cell to see that 10-second interval."}
        </div>
      </> : <div className="-mx-5 -mb-5 max-h-96 overflow-auto"><table className="table">
        <thead className="sticky top-0 bg-surface"><tr><th>Time</th><th>Active</th><th>Idle</th><th>Left</th><th>Right</th><th>Double</th><th>Keys</th><th>Scrolls</th><th>Visibility</th><th>Module</th></tr></thead>
        <tbody>{[...d.timeline].reverse().map(b => <tr key={b.t}><td className="whitespace-nowrap font-mono text-xs">{new Date(b.t).toLocaleTimeString()}</td>
          <td>{b.active}s</td><td>{b.idle}s</td><td>{b.leftClicks}</td><td>{b.rightClicks}</td><td>{b.doubleClicks}</td><td>{b.keys}</td><td>{b.scrolls}</td>
          <td><span className="inline-flex items-center gap-1 text-xs"><Icon name={b.visibility === "hidden" ? "visibility_off" : "visibility"} size={14} />{b.visibility}</span></td><td>/{b.module}</td></tr>)}</tbody>
      </table></div>}
  </Card>;
}
