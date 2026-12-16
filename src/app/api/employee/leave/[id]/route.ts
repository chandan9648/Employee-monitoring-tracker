import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { db } from "@/lib/firebase/admin";
import { requireEmployee } from "@/lib/monitoring/auth";
import { rateLimitUser } from "@/lib/monitoring/rate-limit";
import { errorResponse } from "@/lib/monitoring/http";
import { audit } from "@/lib/employee/server";

// Cancels the caller's own leave request while it is still pending. The record is kept (status "cancelled").
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireEmployee(request);
    rateLimitUser(user.uid, "employeeWrite");
    const { id } = await params;
    const ref = db.collection("leave_requests").doc(id);
    const r = await db.runTransaction(async tx => {
      const snap = await tx.get(ref);
      const l = snap.data();
      if (!snap.exists || !l || l.organizationId !== user.organizationId || l.employeeId !== user.employeeId) return 404;
      if (l.status !== "pending") return 409;
      tx.update(ref, { status: "cancelled", cancelledAt: FieldValue.serverTimestamp() });
      return 200;
    });
    if (r === 404) return NextResponse.json({ error: "Leave request not found" }, { status: 404 });
    if (r === 409) return NextResponse.json({ error: "Only pending requests can be cancelled. Contact HR to change an approved leave." }, { status: 409 });
    await audit(user, "leave.cancel", { leaveId: id });
    return NextResponse.json({ ok: true });
  } catch (e) { return errorResponse(e); }
}
