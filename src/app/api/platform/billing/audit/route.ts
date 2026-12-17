import { NextRequest, NextResponse } from "next/server";
import { errorResponse } from "@/lib/monitoring/http";
import { billingAuditCol, requirePlatformAdmin, toAuditRow } from "@/lib/billing/server";

/** Subscription audit log across companies (or one company with ?companyId=). Platform admins only. */
export async function GET(request: NextRequest) {
  try {
    await requirePlatformAdmin(request);
    const companyId = new URL(request.url).searchParams.get("companyId");
    const q = companyId ? billingAuditCol().where("companyId", "==", companyId).orderBy("timestamp", "desc") : billingAuditCol().orderBy("timestamp", "desc");
    const snap = await q.limit(200).get();
    return NextResponse.json({ items: snap.docs.map(toAuditRow) });
  } catch (e) { return errorResponse(e); }
}
