import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { db } from "@/lib/firebase/admin";
import { errorResponse } from "@/lib/monitoring/http";
import { toMs } from "@/lib/monitoring/members";
import { requireAdminPerm } from "@/lib/admin/server";
import { syncAdminAlerts } from "@/lib/admin/alerts";
import { syncBillingAlerts } from "@/lib/billing/server";
import { expiryFrom, pruneLoaded } from "@/lib/notifications/retention";

const base = (org: string) => db.collection("notifications").where("organizationId", "==", org).where("audience", "==", "admins").orderBy("createdAt", "desc");

/**
 * Admin notification center: newest first, cursor-paginated (?cursor=&type=&unread=1). ?count=1 returns only the
 * unread count (for the bell). Read state is per admin; a notification is deleted 24 h after the first admin reads it. Index: notifications (organizationId, audience, createdAt desc).
 */
export async function GET(request: NextRequest) {
  try {
    const { user } = await requireAdminPerm(request, "notifications.view", { limit: 600, billingExempt: true });
    const org = user.organizationId;
    const p = new URL(request.url).searchParams;
    await syncAdminAlerts(org).catch(e => console.error("alert sync failed", e));
    await syncBillingAlerts(org).catch(e => console.error("billing alert sync failed", e));
    if (p.get("count") === "1") {
      const recent = await base(org).limit(200).select("readBy").get();
      return NextResponse.json({ unread: recent.docs.filter(d => !(d.data().readBy || []).includes(user.uid)).length });
    }
    let q = base(org);
    const cursor = p.get("cursor");
    if (cursor) { const c = await db.collection("notifications").doc(cursor).get(); if (c.exists && c.data()?.organizationId === org) q = q.startAfter(c); }
    const snap = await q.limit(60).get();
    const type = p.get("type"), unread = p.get("unread") === "1";
    const page = snap.docs.slice(0, 50);
    const items = (await pruneLoaded(page)).map(d => {
      const x = d.data();
      return { id: d.id, type: x.type, title: x.title, body: x.body, link: x.link || null, employeeId: x.subjectEmployeeId || null, employeeName: x.subjectName || null, createdAt: toMs(x.createdAt), read: (x.readBy || []).includes(user.uid) };
    }).filter(n => (!type || n.type === type) && (!unread || !n.read));
    return NextResponse.json({ items, nextCursor: snap.docs.length > 50 ? snap.docs[49].id : null });
  } catch (e) { return errorResponse(e); }
}

// Marks the latest 500 notifications read for the caller.
export async function PATCH(request: NextRequest) {
  try {
    const { user } = await requireAdminPerm(request, "notifications.view", { billingExempt: true });
    const snap = await base(user.organizationId).limit(500).select("readBy", "expireAt").get();
    const todo = snap.docs.filter(d => !(d.data().readBy || []).includes(user.uid));
    const expireAt = expiryFrom(Date.now());
    for (let i = 0; i < todo.length; i += 450) {
      const b = db.batch();
      todo.slice(i, i + 450).forEach(d => b.update(d.ref, { readBy: FieldValue.arrayUnion(user.uid), ...(!d.data().expireAt && { expireAt }) }));
      await b.commit();
    }
    return NextResponse.json({ ok: true, updated: todo.length });
  } catch (e) { return errorResponse(e); }
}
