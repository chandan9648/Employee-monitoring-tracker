import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/firebase/admin";
import { errorResponse } from "@/lib/monitoring/http";
import { toMs } from "@/lib/monitoring/members";
import { orgTimeToUtc } from "@/lib/monitoring/summary";
import { auditEventSchema } from "@/lib/admin/schemas";
import { adminAudit, requireAdminPerm } from "@/lib/admin/server";

/**
 * Audit trail, newest first, cursor-paginated. Filters: category (employee, attendance, leave, task, report,
 * settings, permission, auth, department, support, profile), actorUid, from/to, result, q (target/action text).
 * There is no endpoint that edits or deletes audit entries.
 */
export async function GET(request: NextRequest) {
  try {
    const { user } = await requireAdminPerm(request, "audit.view", { billingExempt: true });
    const p = new URL(request.url).searchParams;
    let q: FirebaseFirestore.Query = db.collection("audit_logs").where("organizationId", "==", user.organizationId);
    if (p.get("category")) q = q.where("category", "==", p.get("category"));
    else if (p.get("actorUid")) q = q.where("actorUid", "==", p.get("actorUid"));
    const D = /^\d{4}-\d{2}-\d{2}$/;
    if (D.test(p.get("from") || "")) q = q.where("at", ">=", new Date(orgTimeToUtc(p.get("from")!, 0)));
    if (D.test(p.get("to") || "")) q = q.where("at", "<", new Date(orgTimeToUtc(p.get("to")!, 1440)));
    q = q.orderBy("at", "desc");
    const cursor = p.get("cursor");
    if (cursor) { const c = await db.collection("audit_logs").doc(cursor).get(); if (c.exists && c.data()?.organizationId === user.organizationId) q = q.startAfter(c); }
    const limit = Math.min(100, Math.max(10, Number(p.get("limit")) || 50));
    const snap = await q.limit(limit + 1).get();
    const result = p.get("result"), text = (p.get("q") || "").toLowerCase();
    const items = snap.docs.slice(0, limit).map(d => {
      const x = d.data();
      return { id: d.id, at: toMs(x.at), action: x.action, category: x.category || String(x.action || "").split(".")[0], actorUid: x.actorUid, actorName: x.actorName || null, actorRole: x.actorRole || null,
        targetUid: x.targetUid || null, targetEmployeeId: x.targetEmployeeId || x.employeeId || null, targetName: x.targetName || null, result: x.result || "success",
        ip: x.ip || null, userAgent: x.userAgent || null, details: x.details || Object.fromEntries(Object.entries(x).filter(([k]) => !["organizationId", "actorUid", "action", "at", "employeeId", "targetUid"].includes(k))) };
    }).filter(i => (!result || i.result === result) && (!text || `${i.action} ${i.targetName || ""} ${i.actorName || ""}`.toLowerCase().includes(text)));
    return NextResponse.json({ items, nextCursor: snap.docs.length > limit ? snap.docs[limit - 1].id : null });
  } catch (e) { return errorResponse(e); }
}

// Records admin sign-in / sign-out (sent by the admin panel).
export async function POST(request: NextRequest) {
  try {
    const { user } = await requireAdminPerm(request, undefined, { billingExempt: true });
    const parsed = auditEventSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: "Invalid event" }, { status: 400 });
    await adminAudit(request, user, `auth.admin_${parsed.data.event}`, { targetUid: user.uid, targetName: user.name || user.email });
    return NextResponse.json({ ok: true });
  } catch (e) { return errorResponse(e); }
}
