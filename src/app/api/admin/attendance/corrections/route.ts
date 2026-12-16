import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/firebase/admin";
import { errorResponse } from "@/lib/monitoring/http";
import { toMs } from "@/lib/monitoring/members";
import { directory, requireAdminPerm } from "@/lib/admin/server";
import { dirName } from "@/lib/admin/data";

// Attendance correction requests of the organization (?status=pending|approved|rejected), newest first.
export async function GET(request: NextRequest) {
  try {
    const { user } = await requireAdminPerm(request, ["attendance.view", "attendance.approve"]);
    const org = user.organizationId;
    const status = new URL(request.url).searchParams.get("status");
    let q: FirebaseFirestore.Query = db.collection("attendance_corrections").where("organizationId", "==", org);
    if (status && ["pending", "approved", "rejected"].includes(status)) q = q.where("status", "==", status);
    const [snap, dir] = await Promise.all([q.get(), directory(org)]);
    const byId = new Map(dir.map(e => [e.employeeId, e]));
    const items = snap.docs.map(d => {
      const x = d.data(), e = byId.get(x.employeeId);
      return { id: d.id, employeeId: x.employeeId, uid: e?.uid || x.uid || null, name: e ? dirName(e) : x.employeeName || x.employeeId, department: e?.department || "",
        date: x.date, checkIn: x.checkIn || null, checkOut: x.checkOut || null, reason: x.reason || "", status: x.status,
        createdAt: toMs(x.createdAt), reviewedAt: toMs(x.reviewedAt), reviewedByName: x.reviewedByName || null, reviewNote: x.reviewNote || null };
    }).sort((a, b) => (a.status === "pending" ? 0 : 1) - (b.status === "pending" ? 0 : 1) || (b.createdAt || 0) - (a.createdAt || 0));
    return NextResponse.json({ items, pending: items.filter(i => i.status === "pending").length });
  } catch (e) { return errorResponse(e); }
}
