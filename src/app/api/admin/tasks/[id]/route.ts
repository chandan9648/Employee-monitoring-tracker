import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { db } from "@/lib/firebase/admin";
import { errorResponse } from "@/lib/monitoring/http";
import { notify } from "@/lib/employee/server";
import { taskPatchSchema, zodError } from "@/lib/admin/schemas";
import { activeStaff, adminAudit, requireAdminPerm } from "@/lib/admin/server";
import { dirName } from "@/lib/admin/data";

type Params = { params: Promise<{ id: string }> };
const taskOf = async (org: string, id: string) => {
  const ref = db.collection("employee_tasks").doc(id);
  const snap = await ref.get();
  if (!snap.exists || snap.data()?.organizationId !== org) throw new Error("NOT_FOUND");
  return { ref, data: snap.data()! };
};

// Edits a task: details, deadline, priority, status/progress, completion note or reassignment.
export async function PATCH(request: NextRequest, { params }: Params) {
  try {
    const { user } = await requireAdminPerm(request, "tasks.assign");
    const { id } = await params;
    const parsed = taskPatchSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: zodError(parsed.error) }, { status: 400 });
    const d = parsed.data;
    const { ref, data } = await taskOf(user.organizationId, id);
    const patch: Record<string, unknown> = { updatedAt: FieldValue.serverTimestamp() };
    for (const k of ["title", "description", "priority", "dueDate", "progress", "completionNote"] as const) if (d[k] !== undefined) patch[k] = d[k];
    let reassigned: Awaited<ReturnType<typeof activeStaff>>[number] | undefined;
    if (d.assigneeEmployeeId && d.assigneeEmployeeId !== data.assigneeEmployeeId) {
      reassigned = (await activeStaff(user.organizationId)).find(e => e.employeeId === d.assigneeEmployeeId);
      if (!reassigned) throw new Error("BAD_REQUEST: The new assignee is not an active employee");
      Object.assign(patch, { assigneeEmployeeId: reassigned.employeeId, assigneeUid: reassigned.uid, assigneeName: dirName(reassigned), department: reassigned.department || "" });
    }
    if (d.status) {
      patch.status = d.status;
      if (d.status === "completed") { patch.completedAt = FieldValue.serverTimestamp(); patch.progress = 100; }
      else patch.completedAt = null;
    }
    patch.history = FieldValue.arrayUnion({ at: Date.now(), status: d.status || data.status, progress: (patch.progress as number) ?? data.progress ?? 0, note: `Updated by ${user.name || user.email || "admin"}${reassigned ? ` · reassigned to ${dirName(reassigned)}` : ""}` });
    await ref.update(patch);
    await adminAudit(request, user, reassigned ? "task.reassign" : "task.update", { targetEmployeeId: (reassigned?.employeeId || data.assigneeEmployeeId) as string, targetName: data.title, details: { changed: Object.keys(d) } });
    if (reassigned) await notify({ uid: reassigned.uid, employeeId: reassigned.employeeId, organizationId: user.organizationId, role: reassigned.role }, { type: "task", title: "Task assigned to you", body: (d.title || data.title) as string, link: "/me/tasks" }).catch(() => {});
    return NextResponse.json({ ok: true });
  } catch (e) { return errorResponse(e); }
}

export async function DELETE(request: NextRequest, { params }: Params) {
  try {
    const { user } = await requireAdminPerm(request, "tasks.assign");
    const { id } = await params;
    const { ref, data } = await taskOf(user.organizationId, id);
    await ref.delete();
    await adminAudit(request, user, "task.delete", { targetEmployeeId: data.assigneeEmployeeId, targetName: data.title });
    return NextResponse.json({ ok: true });
  } catch (e) { return errorResponse(e); }
}
