"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/ui/Icon";
import { Avatar, Card, Empty, ErrorBox, Loading, PageHeader, Segmented, StatCard, StatusBadge } from "@/components/ui/ui";
import { downloadCsv } from "@/components/admin/EmployeeForms";
import { ApiError, monitoringFetch } from "@/lib/monitoring/client";
import { fmtDur, fmtN, fmtT, pct } from "@/lib/format";
import type { AttendanceRow } from "@/types/api";

type Filter = "all" | "present" | "absent";

export default function AttendancePage() {
  const router = useRouter();
  const [date, setDate] = useState("");
  const [data, setData] = useState<{ date: string; timezone: string; rows: AttendanceRow[] } | null>(null);
  const [error, setError] = useState<{ message: string; indexUrl?: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<Filter>("all");

  const load = useCallback(async () => {
    setLoading(true);
    try { setData(await monitoringFetch(`/api/admin/attendance?${date ? `from=${date}` : "preset=today"}`, undefined, "GET")); setError(null); }
    catch (e) { setError({ message: e instanceof Error ? e.message : "Unable to load attendance.", indexUrl: e instanceof ApiError ? e.indexUrl : undefined }); }
    finally { setLoading(false); }
  }, [date]);
  useEffect(() => { void load(); }, [load]);

  const rows = useMemo(() => (data?.rows || []).filter(r => !r.disabled), [data]);
  const present = rows.filter(r => r.present);
  const shown = rows.filter(r => filter === "all" || (filter === "present" ? r.present : !r.present))
    .sort((a, b) => Number(b.present) - Number(a.present) || (a.firstActivityAt || 0) - (b.firstActivityAt || 0));
  const totalActive = present.reduce((a, r) => a + r.activeSeconds, 0);

  function exportCsv() {
    if (!data) return;
    downloadCsv(`attendance-${data.date}.csv`,
      ["Date", "Name", "Email", "Department", "Status", "First activity", "Last activity", "Active", "Idle", "Break", "Breaks", "Clicks", "Key presses"],
      shown.map(r => [data.date, r.name, r.email, r.department, r.present ? "Present" : "Absent", fmtT(r.firstActivityAt), fmtT(r.lastActivityAt), fmtDur(r.activeSeconds), fmtDur(r.idleSeconds), fmtDur(r.breakSeconds), r.breaks, r.clicks, r.keyboardInteractions]));
  }

  return <>
    <PageHeader title="Attendance" subtitle={data ? `${data.date} · ${data.timezone}` : "Daily attendance"}
      actions={<>
        <input type="date" className="input !w-auto !py-2" value={date} max={new Date().toISOString().slice(0, 10)} onChange={e => setDate(e.target.value)} aria-label="Date" />
        {date && <button onClick={() => setDate("")} className="btn btn-outline">Today</button>}
        <button onClick={exportCsv} disabled={!shown.length} className="btn btn-primary"><Icon name="download" size={18} />Export CSV</button>
      </>} />
    {error && <ErrorBox {...error} />}
    {loading && !data ? <Loading /> : data && <>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon="how_to_reg" tone="green" label="Present" value={`${present.length} / ${rows.length}`} sub={`${pct(present.length, rows.length)}% attendance`} />
        <StatCard icon="person_off" tone="rose" label="Absent" value={rows.length - present.length} sub="No activity on this day" />
        <StatCard icon="bolt" tone="blue" label="Avg active time" value={present.length ? fmtDur(totalActive / present.length) : "—"} sub={`Team total ${fmtDur(totalActive)}`} />
        <StatCard icon="login" tone="amber" label="Earliest start" value={fmtT(present.reduce<number | null>((m, r) => r.firstActivityAt && (!m || r.firstActivityAt < m) ? r.firstActivityAt : m, null))} />
      </div>

      <Card bodyClass="p-0" title="Daily register" icon="event_available"
        actions={<Segmented value={filter} onChange={setFilter} options={[["all", `All (${rows.length})`], ["present", `Present (${present.length})`], ["absent", `Absent (${rows.length - present.length})`]]} />}>
        {!shown.length ? <Empty icon="event_busy" title="No one to show" />
          : <div className="overflow-x-auto"><table className="table">
            <thead><tr><th>Employee</th><th>Status</th><th>First activity</th><th>Last activity</th><th>Active</th><th>Idle</th><th>Break</th><th>Active share</th><th>Clicks</th></tr></thead>
            <tbody>{shown.map(r => {
              const tracked = r.activeSeconds + r.idleSeconds;
              return <tr key={r.uid} className="cursor-pointer hover:bg-surface-2" onClick={() => router.push(`/admin/employees/${r.uid}`)}>
                <td><div className="flex items-center gap-3"><Avatar name={r.name || r.email} size={32} /><div className="min-w-0"><div className="truncate font-medium">{r.name || r.email}</div><div className="truncate text-xs text-subtle">{r.department || r.email}</div></div></div></td>
                <td><StatusBadge status={r.present ? "present" : "absent"} /></td>
                <td>{fmtT(r.firstActivityAt)}</td><td>{fmtT(r.lastActivityAt)}</td>
                <td className="font-medium">{r.present ? fmtDur(r.activeSeconds) : "—"}</td><td>{r.present ? fmtDur(r.idleSeconds) : "—"}</td>
                <td>{r.breakSeconds ? `${fmtDur(r.breakSeconds)} (${r.breaks})` : "—"}</td>
                <td>{tracked ? <div className="flex items-center gap-2"><div className="h-1.5 w-16 rounded-full bg-surface-2"><div className="h-1.5 rounded-full" style={{ width: `${pct(r.activeSeconds, tracked)}%`, background: "var(--chart-1)" }} /></div><span className="text-xs text-muted">{pct(r.activeSeconds, tracked)}%</span></div> : "—"}</td>
                <td className="text-muted">{r.present ? fmtN(r.clicks) : "—"}</td>
              </tr>;
            })}</tbody>
          </table></div>}
      </Card>
      <p className="text-xs text-subtle">Present = any activity recorded in the app on this day. Times are first and last recorded activity, not building entry/exit.</p>
    </>}
  </>;
}
