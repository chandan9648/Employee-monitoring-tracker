import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { db } from "@/lib/firebase/admin";
import { errorResponse } from "@/lib/monitoring/http";
import { getSettings, leaveBalance, notify } from "@/lib/employee/server";
import { decisionSchema, zodError } from "@/lib/admin/schemas";
import { adminAudit, directory, requireAdminPerm } from "@/lib/admin/server";
import { orgLeaves } from "@/lib/admin/data";

/**
 * Approves or rejects a pending leave request (leave.approve only). Approval re-checks the balance at decision time.
 * The decision is made in a transaction so two reviewers can't both decide it.
 */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requireAdminPerm(request, "leave.approve");
    const { id } = await params;
    const parsed = decisionSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: zodError(parsed.error) }, { status: 400 });
    const { status, note } = parsed.data;
    if (status === "rejected" && note.length < 3) throw new Error("BAD_REQUEST: Give a reason for rejecting");
    const org = user.organizationId;
    const ref = db.collection("leave_requests").doc(id);
    const pre = (await ref.get()).data();
    if (!pre || pre.organizationId !== org) throw new Error("NOT_FOUND");
    const emp = (await directory(org)).find(e => e.employeeId === pre.employeeId);
    if (emp && emp.uid === user.uid) throw new Error("FORBIDDEN"); // nobody approves their own leave
    if (status === "approved") {
      const settings = await getSettings(org);
      const mine = (await orgLeaves(org)).filter(l => l.employeeId === pre.employeeId && l.id !== id);
      const bal = leaveBalance(mine, settings, emp?.leaveQuota || undefined, String(pre.from).slice(0, 4)).find(b => b.type === pre.type);
      if (bal && bal.total - bal.used < pre.days) throw new Error(`BAD_REQUEST: Only ${bal.total - bal.used} ${pre.type} day(s) left this year`);
    }
    await db.runTransaction(async tx => {
      const cur = (await tx.get(ref)).data();
      if (!cur || cur.status !== "pending") throw new Error("CONFLICT: This request was already decided or cancelled");
      tx.update(ref, { status, decisionNote: note || null, decidedAt: FieldValue.serverTimestamp(), decidedBy: user.uid, decidedByName: user.name || user.email || user.uid });
    });
    await adminAudit(request, user, `leave.${status === "approved" ? "approve" : "reject"}`, { targetUid: emp?.uid, targetEmployeeId: pre.employeeId, targetName: emp?.name || pre.employeeName, details: { type: pre.type, from: pre.from, to: pre.to, days: pre.days, note } });
    if (emp) await notify({ uid: emp.uid, employeeId: emp.employeeId, organizationId: org, role: emp.role }, { type: "leave", title: `Leave ${status}`, body: `${pre.type} leave ${pre.from}${pre.to !== pre.from ? ` → ${pre.to}` : ""}${note ? ` · ${note}` : ""}`, link: "/me/leave" }, `leave_${id}_${status}`).catch(() => {});
    return NextResponse.json({ ok: true });
  } catch (e) { return errorResponse(e); }
}
