import { NextRequest, NextResponse } from "next/server";
import { errorResponse } from "@/lib/monitoring/http";
import { requireAdminPerm } from "@/lib/admin/server";
import { REPORT_KEYS, type ReportKey } from "@/lib/admin/report-keys";
import { buildReport } from "@/lib/admin/reports";

// Report preview (?type=…&preset|from&to&department&employeeId). Large reports are trimmed for preview; export gets all rows.
export async function GET(request: NextRequest) {
  try {
    const { user } = await requireAdminPerm(request, "reports.view");
    const p = new URL(request.url).searchParams;
    const type = p.get("type") as ReportKey;
    if (!REPORT_KEYS.includes(type)) throw new Error("BAD_REQUEST: Unknown report type");
    const report = await buildReport(user.organizationId, type, p);
    const limit = 500;
    return NextResponse.json({ ...report, rows: report.rows.slice(0, limit), totalRows: report.rows.length, truncated: report.rows.length > limit });
  } catch (e) { return errorResponse(e); }
}
