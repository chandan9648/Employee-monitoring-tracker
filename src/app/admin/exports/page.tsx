"use client";
import { FormEvent, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { Alert, Card, Empty, ErrorBox, PageHeader, Pill } from "@/components/ui/ui";
import { Skeleton, toast } from "@/components/ui/feedback";
import { useAdmin } from "@/components/admin/AdminShell";
import { DepartmentSelect, EmployeeSelect, RangeFilter, TableWrap, downloadExport, useRange } from "@/components/admin/kit";
import { REPORT_KEYS, REPORT_META, type ReportKey } from "@/lib/admin/report-keys";
import { useApi } from "@/lib/useApi";
import { fmtDT } from "@/lib/format";

type Hist = { id: string; at: number | null; actorName: string; type?: string; format?: string; rows?: number; file?: string; filters?: Record<string, string> };
const FORMATS = [["xlsx", "Excel (.xlsx)", "table_view"], ["csv", "CSV", "csv"], ["pdf", "PDF", "picture_as_pdf"]] as const;

export default function ExportCenter() {
  const { can } = useAdmin();
  const [type, setType] = useState<ReportKey>("attendance");
  const [format, setFormat] = useState<"xlsx" | "csv" | "pdf">("xlsx");
  const range = useRange("30d");
  const [dep, setDep] = useState("");
  const [emp, setEmp] = useState("");
  const [busy, setBusy] = useState(false);
  const h = useApi<{ items: Hist[] }>("/api/admin/reports/export");
  const allowed = can("reports.export");

  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true);
    try { const name = await downloadExport({ type, format, ...range.params, department: dep || undefined, employeeId: emp || undefined }); toast.success("Export ready", name); void h.reload(); }
    catch (x) { toast.error("Export failed", x instanceof Error ? x.message : undefined); }
    finally { setBusy(false); }
  }
  return <div className="space-y-6">
    <PageHeader title="Export Center" subtitle="Generate report files. Every export is permission-checked, rate-limited and recorded in the audit log." />
    {!allowed && <Alert tone="amber">Your role can view reports but not export them. Ask a Super Admin for the “Export reports” permission.</Alert>}
    <div className="grid gap-6 xl:grid-cols-5">
      <Card className="xl:col-span-2" title="New export" icon="download">
        <form onSubmit={submit} className="space-y-4">
          <div><label className="label" htmlFor="x-type">Report</label><select id="x-type" className="input" value={type} onChange={e => setType(e.target.value as ReportKey)}>{REPORT_KEYS.map(k => <option key={k} value={k}>{REPORT_META[k].label}</option>)}</select>
            <p className="mt-1 text-xs text-subtle">{REPORT_META[type].description}</p></div>
          <div><span className="label">Format</span><div className="grid grid-cols-3 gap-2">{FORMATS.map(([f, l, i]) => <button type="button" key={f} onClick={() => setFormat(f)} className={`flex flex-col items-center gap-1 rounded-xl border p-3 text-xs font-medium ${format === f ? "border-brand bg-brand/10 text-brand-fg" : "border-line"}`}><Icon name={i} size={22} />{l}</button>)}</div></div>
          <div><span className="label">Date range</span><RangeFilter r={range} /></div>
          <div className="flex flex-wrap gap-2"><DepartmentSelect value={dep} onChange={setDep} /><EmployeeSelect value={emp} onChange={setEmp} /></div>
          <button disabled={busy || !allowed} className="btn btn-primary w-full"><Icon name={busy ? "progress_activity" : "download"} size={18} className={busy ? "animate-spin" : ""} />{busy ? "Generating…" : "Generate & download"}</button>
          <p className="text-xs text-subtle">Limit: 10 exports per minute per person. Ranges up to 92 days.</p>
        </form>
      </Card>
      <Card className="xl:col-span-3" bodyClass="p-0" title="Recent exports" icon="history" actions={<button className="btn btn-ghost btn-sm" onClick={() => void h.reload()} aria-label="Refresh"><Icon name="refresh" size={16} /></button>}>
        {h.error ? <div className="p-4"><ErrorBox {...h.error} /></div> : !h.data ? <div className="p-5"><Skeleton className="h-48 w-full" /></div> : !h.data.items.length ? <Empty icon="history" title="No exports yet" /> :
          <TableWrap><table className="table">
            <thead><tr><th>When</th><th>By</th><th>Report</th><th>Format</th><th>Filters</th><th>Rows</th></tr></thead>
            <tbody>{h.data.items.map(x => <tr key={x.id}>
              <td className="whitespace-nowrap text-xs">{x.at ? fmtDT(x.at) : "—"}</td><td>{x.actorName}</td>
              <td>{x.type ? REPORT_META[x.type as ReportKey]?.label || x.type : "—"}</td><td><Pill>{x.format || "—"}</Pill></td>
              <td className="max-w-56 truncate text-xs text-muted" title={x.file}>{x.filters ? Object.entries(x.filters).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join(" · ") : "—"}</td>
              <td>{x.rows ?? "—"}</td>
            </tr>)}</tbody></table></TableWrap>}
      </Card>
    </div>
  </div>;
}
