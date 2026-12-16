"use client";
import { useCallback, useEffect, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { Card, Empty, ErrorBox, Loading, Segmented, StatCard, StatusBadge } from "@/components/ui/ui";
import { ActivityChart } from "@/components/charts/Charts";
import { ApiError, monitoringFetch } from "@/lib/monitoring/client";
import { STALE_MS, fmtDT, fmtDur, fmtN, fmtT, pct } from "@/lib/format";
import type { ActivityReport as Report, SessionRow } from "@/types/api";

export type Preset = "today" | "yesterday" | "7d" | "30d" | "custom";
const PRESETS: [Preset, string][] = [["today", "Today"], ["yesterday", "Yesterday"], ["7d", "7 days"], ["30d", "30 days"]];

/** Loads a report from `endpoint` (admin: /api/admin/employees/{uid}, self: /api/me/summary) for a chosen range. */
export function useReport(endpoint: string, liveRefresh = true) {
  const [preset, setPreset] = useState<Preset>("today");
  const [customDate, setCustomDate] = useState("");
  const [data, setData] = useState<Report | null>(null);
  const [error, setError] = useState<{ message: string; indexUrl?: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true);
    const qs = preset === "custom" && customDate ? `from=${customDate}&to=${customDate}` : `preset=${preset === "custom" ? "today" : preset}`;
    try { setData(await monitoringFetch(`${endpoint}?${qs}`, undefined, "GET")); setError(null); }
    catch (e) { setError({ message: e instanceof Error ? e.message : "Unable to load activity.", indexUrl: e instanceof ApiError ? e.indexUrl : undefined }); }
    finally { setLoading(false); }
  }, [endpoint, preset, customDate]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (!liveRefresh || preset !== "today") return; const t = setInterval(load, 30_000); return () => clearInterval(t); }, [preset, load, liveRefresh]);
  return { preset, setPreset, customDate, setCustomDate, data, error, loading, reload: load };
}

export function RangePicker({ r }: { r: ReturnType<typeof useReport> }) {
  return <div className="flex flex-wrap items-center gap-2">
    <Segmented value={r.preset === "custom" ? ("" as Preset) : r.preset} onChange={r.setPreset} options={PRESETS} />
    <input type="date" aria-label="Pick a date" value={r.customDate} max={new Date().toISOString().slice(0, 10)}
      onChange={e => { r.setCustomDate(e.target.value); r.setPreset(e.target.value ? "custom" : "today"); }}
      className={`input !w-auto !py-1.5 ${r.preset === "custom" ? "!border-brand" : ""}`} />
    <button onClick={() => void r.reload()} className="btn btn-outline !py-1.5" aria-label="Refresh"><Icon name="refresh" size={18} className={r.loading ? "animate-spin" : ""} /></button>
  </div>;
}

export function sessionStatus(s: SessionRow) {
  if (s.status === "ended") return "ended";
  return !s.lastHeartbeatAt || Date.now() - s.lastHeartbeatAt > STALE_MS ? "offline" : s.status;
}

/** Stats, activity chart/table, app-section breakdown and session history for a loaded report. */
export function ReportBody({ r, self = false }: { r: ReturnType<typeof useReport>; self?: boolean }) {
  const [view, setView] = useState<"chart" | "table">("chart");
  const { data, error } = r;
  if (!data) return error ? <ErrorBox {...error} /> : <Loading />;
  const { totals: t, range } = data;
  const tracked = t.activeSeconds + t.idleSeconds;
  const clicks = t.leftClicks + t.rightClicks + t.doubleClicks;
  const single = range.granularity === "hour";
  const orgDate = new Intl.DateTimeFormat("en-CA", { timeZone: range.timezone, year: "numeric", month: "2-digit", day: "2-digit" });
  const logins = data.sessions.filter(s => s.loginAt && orgDate.format(s.loginAt) >= range.from && orgDate.format(s.loginAt) <= range.to).length;

  return <>
    <p className="-mt-3 text-xs text-subtle">{range.from === range.to ? range.from : `${range.from} → ${range.to}`} · {range.timezone}</p>
    {error && <ErrorBox {...error} />}
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <StatCard icon="bolt" tone="blue" label="Active time" value={fmtDur(t.activeSeconds)} sub={tracked ? `${pct(t.activeSeconds, tracked)}% of tracked time` : "No activity yet"} />
      <StatCard icon="hourglass_empty" tone="amber" label="Idle time" value={fmtDur(t.idleSeconds)} sub="No input for over a minute" />
      <StatCard icon="coffee" tone="violet" label="Break time" value={fmtDur(t.breakSeconds)} sub={`${t.breaks} break${t.breaks === 1 ? "" : "s"}`} />
      {single
        ? <StatCard icon="login" tone="green" label="First activity" value={fmtT(data.firstActivityAt)} sub={`Last activity ${fmtT(data.lastActivityAt)}`} />
        : <StatCard icon="calendar_month" tone="green" label="Days worked" value={t.daysWorked} sub={t.daysWorked ? `Avg ${fmtDur(t.activeSeconds / t.daysWorked)} active / day` : "—"} />}
    </div>
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <StatCard icon="ads_click" tone="slate" label="Clicks" value={fmtN(clicks)} sub={`Left ${fmtN(t.leftClicks)} · Right ${fmtN(t.rightClicks)} · Double ${fmtN(t.doubleClicks)}`} />
      <StatCard icon="keyboard" tone="slate" label="Key presses" value={fmtN(t.keyboardInteractions)} sub="Count only, never the keys" />
      <StatCard icon="swipe_vertical" tone="slate" label="Scrolls" value={fmtN(t.scrollEvents)} />
      <StatCard icon="visibility_off" tone="slate" label="Tab in background" value={fmtDur(t.hiddenSeconds)} sub={`${logins} login${logins === 1 ? "" : "s"} in this period`} />
    </div>

    <Card title={`Activity by ${single ? "hour" : "day"}`} icon="bar_chart"
      actions={<Segmented value={view} onChange={setView} options={[["chart", "Chart"], ["table", "Table"]]} />}>
      {!tracked ? <Empty icon="monitoring" title="No activity recorded">{self ? "Your activity appears here while you have the app open." : "Nothing was recorded for this period."}</Empty>
        : view === "chart" ? <ActivityChart series={data.series} hourly={single} />
        : <div className="max-h-80 overflow-auto"><table className="table">
          <thead><tr><th>{single ? "Hour" : "Date"}</th><th>Active</th><th>Idle</th><th>Clicks</th><th>Key presses</th></tr></thead>
          <tbody>{data.series.filter(s => s.active || s.idle).map(s => <tr key={s.label}>
            <td className="font-medium">{s.date || s.label}</td><td>{fmtDur(s.active)}</td><td>{fmtDur(s.idle)}</td><td>{fmtN(s.clicks)}</td><td>{fmtN(s.keys)}</td>
          </tr>)}</tbody>
        </table></div>}
    </Card>

    <div className="grid gap-6 xl:grid-cols-3">
      <Card title="Where time was spent" icon="donut_small" className="xl:col-span-1">
        {data.modules.length ? <ul className="space-y-3">{data.modules.map(m => <li key={m.name}>
          <div className="mb-1 flex justify-between text-sm"><span className="font-medium">/{m.name}</span><span className="text-muted">{fmtDur(m.activeSeconds)} · {pct(m.activeSeconds, t.activeSeconds)}%</span></div>
          <div className="h-2 rounded-full bg-surface-2"><div className="h-2 rounded-full" style={{ width: `${pct(m.activeSeconds, t.activeSeconds)}%`, background: "var(--chart-1)" }} /></div>
        </li>)}</ul> : <p className="text-sm text-muted">No app sections used in this period.</p>}
      </Card>

      <Card title="Login sessions" icon="history" className="xl:col-span-2" bodyClass="p-0">
        {data.sessionsError ? <div className="p-5"><ErrorBox message={data.sessionsError.error} indexUrl={data.sessionsError.indexUrl} /></div>
          : data.sessions.length ? <div className="max-h-[420px] overflow-auto"><table className="table">
            <thead className="sticky top-0 bg-surface"><tr><th>Sign in</th><th>Sign out / last seen</th><th>Duration</th><th>Status</th><th>Active</th><th>Break</th><th>Device</th></tr></thead>
            <tbody>{data.sessions.map(s => {
              const end = s.logoutAt || s.lastHeartbeatAt; const st = sessionStatus(s);
              return <tr key={s.id}>
                <td className="whitespace-nowrap">{fmtDT(s.loginAt)}</td>
                <td className="whitespace-nowrap text-muted">{fmtDT(end)}{s.logoutReason === "connection_lost" && <span className="ml-1 text-xs text-subtle">(no sign-out)</span>}</td>
                <td>{s.loginAt && end ? fmtDur((end - s.loginAt) / 1000) : "—"}</td>
                <td><StatusBadge status={st} /></td>
                <td>{fmtDur(s.totalActiveSeconds)}</td><td>{fmtDur(s.totalBreakSeconds)}</td>
                <td className="whitespace-nowrap text-muted">{[s.device?.browser, s.device?.os].filter(Boolean).join(" · ") || "—"}</td>
              </tr>;
            })}</tbody>
          </table></div> : <Empty icon="history" title="No sessions yet" />}
      </Card>
    </div>
  </>;
}
