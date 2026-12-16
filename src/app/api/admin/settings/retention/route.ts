import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { db } from "@/lib/firebase/admin";
import { errorResponse } from "@/lib/monitoring/http";
import { adminAudit, getCompany, requireAdminPerm } from "@/lib/admin/server";

/**
 * Deletes raw 5–10 s activity intervals (activity_batches) older than the retention period. Daily summaries,
 * attendance and sessions are kept. Up to ~9,000 documents per call; `more: true` means run it again.
 * Admins run it from System Settings; a scheduler can call it with header x-cron-secret: $CRON_SECRET.
 */
async function purge(org: string, days: number) {
  const cutoff = new Date(Date.now() - days * 86_400_000);
  let deleted = 0;
  for (let i = 0; i < 20; i++) {
    const snap = await db.collection("activity_batches").where("organizationId", "==", org).where("intervalStart", "<", cutoff).limit(450).get();
    if (snap.empty) return { deleted, more: false, cutoff: cutoff.toISOString() };
    const batch = db.batch(); snap.docs.forEach(d => batch.delete(d.ref)); await batch.commit();
    deleted += snap.size;
  }
  return { deleted, more: true, cutoff: cutoff.toISOString() };
}

export async function POST(request: NextRequest) {
  try {
    const secret = process.env.CRON_SECRET, given = request.headers.get("x-cron-secret");
    if (given) {
      if (!secret || given.length !== secret.length || !timingSafeEqual(Buffer.from(given), Buffer.from(secret))) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
      const orgs = (await db.collection("company_settings").select().get()).docs.map(d => d.id);
      const results: Record<string, unknown> = {};
      for (const org of orgs) results[org] = await purge(org, (await getCompany(org)).retentionDays);
      return NextResponse.json({ ok: true, results });
    }
    const { user, company } = await requireAdminPerm(request, "settings.manage", { bucket: "sensitive" });
    const r = await purge(user.organizationId, company.retentionDays);
    await adminAudit(request, user, "settings.retention_purge", { details: { ...r, retentionDays: company.retentionDays } });
    return NextResponse.json({ ok: true, ...r, retentionDays: company.retentionDays });
  } catch (e) { return errorResponse(e); }
}
