import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/firebase/admin";
import { errorResponse } from "@/lib/monitoring/http";
import { num, toMs } from "@/lib/monitoring/members";
import { orgTimeToUtc } from "@/lib/monitoring/summary";
import { STALE_MS } from "@/lib/format";
import { directory, requireAdminPerm } from "@/lib/admin/server";
import { dirName, rangeFrom } from "@/lib/admin/data";

/**
 * Session history, newest first, with cursor pagination (?cursor=<sessionId>&limit=).
 * Filters: preset/from/to, employeeId, status (open|ended|disconnected). Uses the
 * (organizationId, loginAt desc) or (organizationId, employeeId, loginAt desc) index.
 */
export async function GET(request: NextRequest) {
  try {
    const { user } = await requireAdminPerm(request, "monitoring.view");
    const params = new URL(request.url).searchParams;
    const { from, to } = rangeFrom(params, 366);
    const limit = Math.min(200, Math.max(10, Number(params.get("limit")) || 50));
    const dir = await directory(user.organizationId);
    const byId = new Map(dir.map(e => [e.employeeId, e]));
    let q: FirebaseFirestore.Query = db.collection("employee_sessions").where("organizationId", "==", user.organizationId);
    const emp = params.get("employeeId");
    if (emp) {
      const e = dir.find(x => x.employeeId === emp || x.uid === emp);
      if (!e) throw new Error("NOT_FOUND");
      q = q.where("employeeId", "==", e.employeeId);
    }
    q = q.where("loginAt", ">=", new Date(orgTimeToUtc(from, 0))).where("loginAt", "<", new Date(orgTimeToUtc(to, 1440))).orderBy("loginAt", "desc");
    const cursor = params.get("cursor");
    if (cursor) {
      const c = await db.collection("employee_sessions").doc(cursor).get();
      if (c.exists && c.data()?.organizationId === user.organizationId) q = q.startAfter(c);
    }
    const snap = await q.limit(limit + 1).get();
    const now = Date.now();
    const status = params.get("status");
    const sessions = snap.docs.slice(0, limit).map(d => {
      const s = d.data(), e = byId.get(s.employeeId), hb = toMs(s.lastHeartbeatAt);
      const open = s.status !== "ended";
      const stale = open && (!hb || now - hb > STALE_MS);
      return {
        id: d.id, uid: e?.uid || null, employeeId: s.employeeId, name: e ? dirName(e) : s.employeeId, department: e?.department || "",
        status: stale ? "disconnected" : s.status, open, stale, loginAt: toMs(s.loginAt), logoutAt: toMs(s.logoutAt), lastHeartbeatAt: hb, logoutReason: s.logoutReason || null,
        device: s.device || null, module: s.currentModule || null,
        activeSeconds: num(s.totalActiveSeconds), idleSeconds: num(s.totalIdleSeconds), breakSeconds: num(s.totalBreakSeconds),
        clicks: num(s.totalClicks), keys: num(s.totalKeyboardInteractions), scrolls: num(s.totalScrollEvents)
      };
    }).filter(s => !status || (status === "open" ? s.open && !s.stale : status === "ended" ? !s.open : s.stale || s.logoutReason === "connection_lost"));
    return NextResponse.json({ sessions, nextCursor: snap.docs.length > limit ? snap.docs[limit - 1].id : null, range: { from, to } });
  } catch (e) { return errorResponse(e); }
}
