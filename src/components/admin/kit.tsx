"use client";
import { useMemo, useState } from "react";
import { BarElement, CategoryScale, Chart as ChartJS, LinearScale, Tooltip, type ChartOptions } from "chart.js";
import { Bar } from "react-chartjs-2";
import { Icon } from "@/components/ui/Icon";
import { Segmented } from "@/components/ui/ui";
import { toast } from "@/components/ui/feedback";
import { useChartTheme } from "@/components/charts/Charts";
import { authHeaders } from "@/lib/monitoring/client";
import { useAdmin } from "@/components/admin/AdminShell";

ChartJS.register(CategoryScale, LinearScale, BarElement, Tooltip);

export const hrs = (s = 0) => `${(s / 3600).toFixed(1)}h`;
export const pctTxt = (v: number | null | undefined) => (v === null || v === undefined ? "—" : `${v}%`);
export const todayLocal = () => new Date().toLocaleDateString("en-CA");

// ---------- date range ----------
export type Preset = "today" | "yesterday" | "7d" | "30d" | "custom";
/** Date-range state shared by filters: preset or custom from/to. `qs` is ready to append to an API URL. */
export function useRange(initial: Preset = "7d") {
  const [preset, setPreset] = useState<Preset>(initial);
  const [from, setFrom] = useState(""); const [to, setTo] = useState("");
  const qs = preset === "custom" && from ? `from=${from}&to=${to || from}` : `preset=${preset === "custom" ? "7d" : preset}`;
  return { preset, setPreset, from, setFrom, to, setTo, qs, params: Object.fromEntries(new URLSearchParams(qs)) as Record<string, string> };
}
export type Range = ReturnType<typeof useRange>;

export function RangeFilter({ r, presets = ["today", "yesterday", "7d", "30d"] }: { r: Range; presets?: Exclude<Preset, "custom">[] }) {
  const labels: Record<string, string> = { today: "Today", yesterday: "Yesterday", "7d": "Last 7 days", "30d": "Last 30 days" };
  const max = todayLocal();
  return <div className="flex flex-wrap items-center gap-2">
    <Segmented value={r.preset === "custom" ? ("" as Preset) : r.preset} onChange={v => r.setPreset(v)} options={presets.map(p => [p, labels[p]] as [Preset, string])} />
    <div className={`flex items-center gap-1 rounded-lg border bg-surface px-2 py-1 ${r.preset === "custom" ? "border-brand" : "border-line"}`}>
      <Icon name="date_range" size={16} className="text-subtle" />
      <input type="date" aria-label="From date" max={max} value={r.from} onChange={e => { r.setFrom(e.target.value); if (e.target.value) r.setPreset("custom"); }} className="bg-transparent text-xs outline-none" />
      <span className="text-xs text-subtle">→</span>
      <input type="date" aria-label="To date" min={r.from} max={max} value={r.to} onChange={e => { r.setTo(e.target.value); if (r.from) r.setPreset("custom"); }} className="bg-transparent text-xs outline-none" />
    </div>
  </div>;
}

// ---------- pagination / tables ----------
export function Pagination({ page, pages, total, onPage, label = "results" }: { page: number; pages: number; total: number; onPage: (p: number) => void; label?: string }) {
  if (total === 0) return null;
  return <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-3 text-xs text-muted">
    <span>{total} {label} · page {page} of {pages}</span>
    <div className="flex gap-1">
      <button className="btn btn-outline btn-sm" disabled={page <= 1} onClick={() => onPage(1)} aria-label="First page"><Icon name="first_page" size={16} /></button>
      <button className="btn btn-outline btn-sm" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page"><Icon name="chevron_left" size={16} /></button>
      <button className="btn btn-outline btn-sm" disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Next page"><Icon name="chevron_right" size={16} /></button>
      <button className="btn btn-outline btn-sm" disabled={page >= pages} onClick={() => onPage(pages)} aria-label="Last page"><Icon name="last_page" size={16} /></button>
    </div>
  </div>;
}

/** Client-side paging for lists the API returns whole (already filtered server-side). */
export function usePaged<T>(items: T[], size = 20) {
  const [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(items.length / size));
  const p = Math.min(page, pages);
  const slice = items.slice((p - 1) * size, p * size);
  return { rows: slice, items: slice, page: p, pages, total: items.length, setPage, onPage: setPage };
}

export function SortTh<K extends string>({ k, label, sort, setSort, className = "" }: { k: K; label: string; sort: { key: K; dir: "asc" | "desc" }; setSort: (s: { key: K; dir: "asc" | "desc" }) => void; className?: string }) {
  const on = sort.key === k;
  return <th className={className} aria-sort={on ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}>
    <button className="inline-flex items-center gap-1 uppercase hover:text-fg" onClick={() => setSort({ key: k, dir: on && sort.dir === "asc" ? "desc" : "asc" })}>
      {label}<Icon name={on ? (sort.dir === "asc" ? "arrow_upward" : "arrow_downward") : "unfold_more"} size={14} />
    </button>
  </th>;
}
/** Sorts rows by a key with nulls last. */
export function sortRows<T>(rows: T[], key: keyof T, dir: "asc" | "desc") {
  return [...rows].sort((a, b) => {
    const x = a[key] as unknown, y = b[key] as unknown;
    if (x === y) return 0;
    if (x === null || x === undefined) return 1;
    if (y === null || y === undefined) return -1;
    const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true });
    return dir === "asc" ? c : -c;
  });
}

export function Tabs<T extends string>({ value, onChange, tabs }: { value: T; onChange: (v: T) => void; tabs: { id: T; label: string; icon?: string; badge?: number; hidden?: boolean }[] }) {
  return <div className="flex gap-1 overflow-x-auto border-b border-line" role="tablist">
    {tabs.filter(t => !t.hidden).map(t => <button key={t.id} role="tab" aria-selected={value === t.id} onClick={() => onChange(t.id)}
      className={`-mb-px flex items-center gap-2 whitespace-nowrap border-b-2 px-3.5 py-2.5 text-sm font-medium transition ${value === t.id ? "border-accent text-fg" : "border-transparent text-muted hover:text-fg"}`}>
      {t.icon && <Icon name={t.icon} size={18} />}{t.label}
      {!!t.badge && <span className="rounded-full bg-accent px-1.5 text-[11px] font-semibold leading-5 text-white">{t.badge}</span>}
    </button>)}
  </div>;
}

export function SearchInput({ value, onChange, placeholder = "Search…" }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  return <div className="relative w-full min-w-0 sm:w-auto sm:min-w-52 sm:max-w-xs sm:flex-1">
    <Icon name="search" size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-subtle" />
    <input value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} className="input !py-2 !pl-9" />
    {value && <button onClick={() => onChange("")} className="absolute right-2 top-1/2 -translate-y-1/2 text-subtle hover:text-fg" aria-label="Clear search"><Icon name="close" size={16} /></button>}
  </div>;
}

/** Department filter built from the people list in context. */
export function DepartmentSelect({ value, onChange, className = "" }: { value: string; onChange: (v: string) => void; className?: string }) {
  const { people, loadPeople } = useAdmin();
  const deps = useMemo(() => [...new Set((people || []).map(p => p.department).filter(Boolean))].sort(), [people]);
  return <select className={`input !w-auto !py-2 ${className}`} value={value} onFocus={() => loadPeople()} onChange={e => onChange(e.target.value)} aria-label="Department">
    <option value="">All departments</option>{deps.map(d => <option key={d} value={d}>{d}</option>)}
  </select>;
}
/** Single employee picker (monitored staff), value = employeeId. */
export function EmployeeSelect({ value, onChange, allLabel = "All employees", className = "", includeAdmins = false }: { value: string; onChange: (v: string) => void; allLabel?: string | null; className?: string; includeAdmins?: boolean }) {
  const { people, loadPeople } = useAdmin();
  const list = useMemo(() => (people || []).filter(p => p.active && (includeAdmins || !["super_admin", "admin", "hr"].includes(p.role))).sort((a, b) => a.name.localeCompare(b.name)), [people, includeAdmins]);
  return <select className={`input !w-auto !py-2 ${className}`} value={value} onFocus={() => loadPeople()} onMouseDown={() => loadPeople()} onChange={e => onChange(e.target.value)} aria-label="Employee">
    {allLabel !== null && <option value="">{allLabel}</option>}
    {!people && value && <option value={value}>Loading…</option>}
    {list.map(p => <option key={p.uid} value={p.employeeId}>{p.name} · {p.employeeId}</option>)}
  </select>;
}

// ---------- downloads ----------
/** Asks the server for a report file and saves it. The server checks permission, rate-limits and audit-logs it. */
export async function downloadExport(body: Record<string, string | undefined>) {
  const res = await fetch("/api/admin/reports/export", { method: "POST", headers: await authHeaders(), body: JSON.stringify(body) });
  if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error(j.error || `Export failed (${res.status})`); }
  const blob = await res.blob();
  const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") || "")?.[1] || `report.${body.format}`;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  return name;
}

/** Excel / CSV / PDF buttons for one report type with the current filters. Hidden without reports.export. */
export function ExportButtons({ type, filters, size = "sm" }: { type: string; filters: Record<string, string | undefined>; size?: "sm" | "md" }) {
  const { can } = useAdmin();
  const [busy, setBusy] = useState("");
  if (!can("reports.export")) return null;
  const run = async (format: "xlsx" | "csv" | "pdf") => {
    setBusy(format);
    try { const name = await downloadExport({ type, format, ...filters }); toast.success("Export ready", name); }
    catch (e) { toast.error("Export failed", e instanceof Error ? e.message : undefined); }
    finally { setBusy(""); }
  };
  const cls = `btn btn-outline ${size === "sm" ? "btn-sm" : ""}`;
  return <div className="flex gap-1" role="group" aria-label="Export">
    {([["xlsx", "Excel", "table_view"], ["csv", "CSV", "csv"], ["pdf", "PDF", "picture_as_pdf"]] as const).map(([f, l, i]) =>
      <button key={f} className={cls} disabled={!!busy} onClick={() => void run(f)}><Icon name={busy === f ? "progress_activity" : i} size={16} className={busy === f ? "animate-spin" : ""} />{l}</button>)}
  </div>;
}

// ---------- charts ----------
/** Horizontal bars for one measure (one colour, no legend). Values are already in display units. */
export function HBars({ rows, format, height, ariaLabel, slot = 1 }: { rows: { label: string; value: number }[]; format: (v: number) => string; height?: number; ariaLabel: string; slot?: 1 | 2 | 3 }) {
  const t = useChartTheme();
  const data = useMemo(() => ({
    labels: rows.map(r => r.label),
    datasets: t ? [{ label: ariaLabel, data: rows.map(r => r.value), backgroundColor: [t.c1, t.c2, t.c3][slot - 1], borderRadius: 4, borderSkipped: "start" as const, maxBarThickness: 18 }] : []
  }), [rows, t, slot, ariaLabel]);
  const options = useMemo<ChartOptions<"bar">>(() => !t ? {} : ({
    indexAxis: "y", responsive: true, maintainAspectRatio: false, animation: { duration: 250 },
    plugins: { legend: { display: false }, tooltip: { backgroundColor: t.tooltip, titleColor: t.tooltipFg, bodyColor: t.tooltipFg, padding: 10, cornerRadius: 8, displayColors: false, titleFont: { family: t.font }, bodyFont: { family: t.font }, callbacks: { label: ctx => format(ctx.parsed.x || 0) } } },
    scales: {
      x: { beginAtZero: true, grid: { color: t.line }, border: { display: false }, ticks: { color: t.muted, font: { family: t.font, size: 11 }, maxTicksLimit: 6, callback: v => format(Number(v)) } },
      y: { grid: { display: false }, border: { color: t.line }, ticks: { color: t.fg, font: { family: t.font, size: 12 } } }
    }
  }), [t, format]);
  if (!t) return <div style={{ height: height || 200 }} />;
  return <div style={{ height: height || Math.max(140, rows.length * 32 + 30) }}><Bar data={data} options={options} role="img" aria-label={ariaLabel} /></div>;
}

/** Small "x of y" meter with label, e.g. break used vs limit. Over the limit turns rose and says so. */
export function Meter({ value, max, label }: { value: number; max: number; label?: string }) {
  const p = max ? Math.min(100, (value / max) * 100) : 0, over = max > 0 && value > max;
  return <div className="min-w-24">
    <div className="h-1.5 overflow-hidden rounded-full bg-surface-2"><div className={`h-full rounded-full ${over ? "bg-rose-500" : "bg-brand"}`} style={{ width: `${p}%` }} /></div>
    {label && <p className={`mt-1 text-[11px] ${over ? "font-medium text-rose-600 dark:text-rose-400" : "text-subtle"}`}>{label}{over ? " · over limit" : ""}</p>}
  </div>;
}

/** Wraps a table so it scrolls horizontally on small screens. */
export function TableWrap({ children }: { children: React.ReactNode }) {
  return <div className="overflow-x-auto">{children}</div>;
}
