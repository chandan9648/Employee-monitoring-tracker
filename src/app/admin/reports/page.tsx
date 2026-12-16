"use client";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { Icon } from "@/components/ui/Icon";
import { Alert, Card, Empty, ErrorBox, PageHeader } from "@/components/ui/ui";
import { Skeleton } from "@/components/ui/feedback";
import { DepartmentSelect, EmployeeSelect, ExportButtons, Pagination, RangeFilter, TableWrap, usePaged, useRange } from "@/components/admin/kit";
import { REPORT_KEYS, REPORT_META, type ReportKey } from "@/lib/admin/report-keys";
import { useApi } from "@/lib/useApi";

type ColType = "text" | "number" | "hours" | "minutes" | "percent" | "datetime" | "date" | "time";
type Cell = string | number | null;
type Report = { title: string; subtitle: string; columns: { key: string; label: string; type?: ColType }[]; rows: Record<string, Cell>[]; totalRows: number; truncated: boolean };

/** Same display rules as the server's export (durations are seconds, shown as hours). */
export function cellText(v: Cell | undefined, type: ColType = "text") {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v !== "number") return v;
  if (type === "hours") return `${(v / 3600).toFixed(2)}h`;
  if (type === "minutes") return `${Math.round(v / 60)} min`;
  if (type === "percent") return `${v}%`;
  if (type === "datetime") return new Date(v).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  if (type === "time") return new Date(v).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  return v.toLocaleString();
}

export default function ReportsAnalytics() {
  const sp = useSearchParams();
  const [type, setType] = useState<ReportKey>((REPORT_KEYS as readonly string[]).includes(sp.get("type") || "") ? (sp.get("type") as ReportKey) : "attendance");
  const range = useRange("7d");
  const [dep, setDep] = useState("");
  const [emp, setEmp] = useState("");
  const filters = { ...range.params, department: dep || undefined, employeeId: emp || undefined };
  const qs = new URLSearchParams({ type, ...range.params, ...(dep && { department: dep }), ...(emp && { employeeId: emp }) });
  const r = useApi<Report>(`/api/admin/reports?${qs}`);
  const paged = usePaged(r.data?.rows || [], 50);
  return <div className="space-y-6">
    <PageHeader title="Reports & Analytics" subtitle="Pick a report, set filters, preview and export to Excel, CSV or PDF." />
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">{REPORT_KEYS.map(k => <button key={k} onClick={() => setType(k)}
      className={`card flex items-start gap-3 p-3 text-left transition hover:ring-2 hover:ring-brand/50 ${type === k ? "ring-2 ring-brand" : ""}`}>
      <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${type === k ? "bg-brand text-white" : "bg-surface-2 text-muted"}`}><Icon name={REPORT_META[k].icon} size={20} /></span>
      <span className="min-w-0"><span className="block text-sm font-medium">{REPORT_META[k].label}</span><span className="line-clamp-2 text-[11px] text-subtle">{REPORT_META[k].description}</span></span>
    </button>)}</div>

    <div className="flex flex-wrap items-center gap-2"><RangeFilter r={range} /><DepartmentSelect value={dep} onChange={setDep} /><EmployeeSelect value={emp} onChange={setEmp} />
      <div className="ml-auto"><ExportButtons type={type} filters={filters} size="md" /></div></div>

    <Card bodyClass="p-0" title={r.data?.title || REPORT_META[type].label} icon={REPORT_META[type].icon} actions={r.data && <span className="text-xs text-subtle">{r.data.subtitle} · {r.data.totalRows} row{r.data.totalRows === 1 ? "" : "s"}{r.loading ? " · loading…" : ""}</span>}>
      {r.error ? <div className="p-4"><ErrorBox {...r.error} /></div> : !r.data ? <div className="p-5"><Skeleton className="h-72 w-full" /></div> : !r.data.rows.length ? <Empty icon="summarize" title="No data for these filters" /> : <>
        {r.data.truncated && <div className="p-3"><Alert tone="blue">Preview shows the first {r.data.rows.length} rows. Exports contain all {r.data.totalRows}.</Alert></div>}
        <TableWrap><table className="table">
          <thead><tr>{r.data.columns.map(c => <th key={c.key} className={c.type && c.type !== "text" && c.type !== "date" ? "text-right" : ""}>{c.label}</th>)}</tr></thead>
          <tbody>{paged.items.map((row, i) => <tr key={i}>{r.data!.columns.map(c => <td key={c.key} className={`whitespace-nowrap ${c.type && c.type !== "text" && c.type !== "date" ? "text-right tabular-nums" : ""}`}>{cellText(row[c.key], c.type)}</td>)}</tr>)}</tbody>
        </table></TableWrap>
        <Pagination {...paged} label="rows" />
      </>}
    </Card>
  </div>;
}
