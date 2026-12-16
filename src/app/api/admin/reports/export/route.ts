import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/firebase/admin";
import { errorResponse } from "@/lib/monitoring/http";
import { toMs } from "@/lib/monitoring/members";
import { exportSchema, zodError } from "@/lib/admin/schemas";
import { adminAudit, requireAdminPerm } from "@/lib/admin/server";
import { EXPORT_TYPES, renderReport } from "@/lib/admin/export";
import { buildReport } from "@/lib/admin/reports";

/**
 * Generates a report file (CSV, Excel or PDF) on the server. Requires reports.export, is rate-limited
 * (10 per minute per admin) and every export is written to the audit log with its filters and row count.
 */
export async function POST(request: NextRequest) {
  try {
    const { user } = await requireAdminPerm(request, "reports.export", { bucket: "export" });
    const parsed = exportSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: zodError(parsed.error) }, { status: 400 });
    const { type, format, ...filters } = parsed.data;
    const params = new URLSearchParams(Object.entries(filters).filter(([, v]) => v).map(([k, v]) => [k, String(v)]));
    const report = await buildReport(user.organizationId, type, params);
    const bytes = await renderReport(report, format);
    const name = `${type.replace(/_/g, "-")}-${report.subtitle.split(" ")[0]}${report.subtitle.includes(" to ") ? `-to-${report.subtitle.split(" to ")[1].split(" ")[0]}` : ""}.${EXPORT_TYPES[format].ext}`.replace(/[^a-zA-Z0-9._-]/g, "_");
    await adminAudit(request, user, "report.export", { details: { type, format, filters, rows: report.rows.length, file: name } });
    return new NextResponse(Buffer.from(bytes), { headers: { "Content-Type": EXPORT_TYPES[format].mime, "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store" } });
  } catch (e) { return errorResponse(e); }
}

// Export history (from the audit log): who exported what, when.
export async function GET(request: NextRequest) {
  try {
    const { user } = await requireAdminPerm(request, ["reports.export", "audit.view"]);
    const snap = await db.collection("audit_logs").where("organizationId", "==", user.organizationId).where("category", "==", "report").orderBy("at", "desc").limit(50).get();
    return NextResponse.json({ items: snap.docs.map(d => { const x = d.data(); return { id: d.id, at: toMs(x.at), actorName: x.actorName, ...(x.details || {}) }; }) });
  } catch (e) { return errorResponse(e); }
}
