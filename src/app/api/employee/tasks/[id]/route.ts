import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { db } from "@/lib/firebase/admin";
import { requireEmployee } from "@/lib/monitoring/auth";
import { rateLimitUser } from "@/lib/monitoring/rate-limit";
import { errorResponse } from "@/lib/monitoring/http";
import { taskPatchSchema, zodMessage } from "@/lib/employee/schemas";
import { audit, toTask } from "@/lib/employee/server";

// Updates status, progress or a note on the caller's own task. Title, assignee, priority and deadline are read-only.
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireEmployee(request);
    rateLimitUser(user.uid, "employeeWrite");
    const { id } = await params;
    const parsed = taskPatchSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 });
    const ref = db.collection("employee_tasks").doc(id);
    const updated = await db.runTransaction(async tx => {
      const snap = await tx.get(ref);
      const t = snap.data();
      // Another person's task looks exactly like a missing one.
      if (!snap.exists || !t || t.organizationId !== user.organizationId || t.assigneeEmployeeId !== user.employeeId) return null;
      const { status, note } = parsed.data;
      let progress = parsed.data.progress ?? t.progress ?? 0;
      const nextStatus = status ?? (progress >= 100 ? "completed" : t.status === "completed" && progress < 100 ? "in_progress" : t.status || "pending");
      if (nextStatus === "completed") progress = 100;
      else if (nextStatus === "pending" && parsed.data.progress === undefined) progress = 0;
      const now = new Date();
      const patch: Record<string, unknown> = {
        status: nextStatus, progress, updatedAt: FieldValue.serverTimestamp(),
        history: FieldValue.arrayUnion({ at: now.getTime(), status: nextStatus, progress, note: note || "", by: user.uid })
      };
      if (nextStatus === "completed" && t.status !== "completed") { patch.completedAt = now; if (note) patch.completionNote = note; }
      if (nextStatus !== "completed") patch.completedAt = null;
      tx.update(ref, patch);
      return toTask(id, { ...t, ...patch, history: [...(t.history || []), { at: now.getTime(), status: nextStatus, progress, note: note || "" }], completedAt: nextStatus === "completed" ? now : null });
    });
    if (!updated) return NextResponse.json({ error: "Task not found" }, { status: 404 });
    await audit(user, "task.update", { taskId: id, status: updated.status, progress: updated.progress });
    return NextResponse.json({ task: updated });
  } catch (e) { return errorResponse(e); }
}
