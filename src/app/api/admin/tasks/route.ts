import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { db } from "@/lib/firebase/admin";
import { errorResponse } from "@/lib/monitoring/http";
import { taskCreateSchema, zodError } from "@/lib/admin/schemas";
import { activeStaff, adminAudit, directory, requireAdminPerm } from "@/lib/admin/server";
import { dirName, orgTasks, today } from "@/lib/admin/data";

/**
 * Tasks of the organization with filters (?status=pending|in_progress|completed|overdue, employeeId, department,
 * priority, q) and pagination (?page, pageSize). Counts and per-employee completion come with every response.
 */
export async function GET(request: NextRequest) {
  try {
    const { user } = await requireAdminPerm(request, ["tasks.view", "tasks.assign"]);
    const p = new URL(request.url).searchParams;
    const [tasks, dir] = await Promise.all([orgTasks(user.organizationId), directory(user.organizationId)]);
    const byId = new Map(dir.map(e => [e.employeeId, e]));
    const all = tasks.map(t => { const e = byId.get(t.assigneeEmployeeId); return { ...t, assigneeName: e ? dirName(e) : t.assigneeName || t.assigneeEmployeeId, assigneeUid: e?.uid || null, department: e?.department || t.department }; });
    const st = p.get("status"), emp = p.get("employeeId"), dep = p.get("department"), pri = p.get("priority"), q = (p.get("q") || "").toLowerCase();
    const items = all.filter(t => (!st || (st === "overdue" ? t.overdue : t.status === st)) && (!emp || t.assigneeEmployeeId === emp) && (!dep || t.department === dep) && (!pri || t.priority === pri)
      && (!q || t.title.toLowerCase().includes(q) || t.assigneeName.toLowerCase().includes(q)));
    const pageSize = Math.min(100, Math.max(5, Number(p.get("pageSize")) || 20));
    const pages = Math.max(1, Math.ceil(items.length / pageSize)), page = Math.min(pages, Math.max(1, Number(p.get("page")) || 1));
    const perEmployee = new Map<string, { employeeId: string; uid: string | null; name: string; department: string; total: number; completed: number; overdue: number; inProgress: number }>();
    for (const t of all) {
      const r = perEmployee.get(t.assigneeEmployeeId) || { employeeId: t.assigneeEmployeeId, uid: t.assigneeUid, name: t.assigneeName, department: t.department, total: 0, completed: 0, overdue: 0, inProgress: 0 };
      r.total++; if (t.status === "completed") r.completed++; if (t.overdue) r.overdue++; if (t.status === "in_progress") r.inProgress++;
      perEmployee.set(t.assigneeEmployeeId, r);
    }
    return NextResponse.json({
      items: items.slice((page - 1) * pageSize, page * pageSize), total: items.length, page, pages, pageSize, today: today(),
      counts: { all: all.length, pending: all.filter(t => t.status === "pending").length, in_progress: all.filter(t => t.status === "in_progress").length, completed: all.filter(t => t.status === "completed").length, overdue: all.filter(t => t.overdue).length },
      perEmployee: [...perEmployee.values()].map(r => ({ ...r, completionRate: r.total ? Math.round((r.completed / r.total) * 1000) / 10 : null })).sort((a, b) => b.total - a.total)
    });
  } catch (e) { return errorResponse(e); }
}

/** Creates one task per assignee (chosen employees and/or everyone in a department), grouped by groupId. */
export async function POST(request: NextRequest) {
  try {
    const { user } = await requireAdminPerm(request, "tasks.assign");
    const parsed = taskCreateSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: zodError(parsed.error) }, { status: 400 });
    const d = parsed.data;
    const staff = await activeStaff(user.organizationId);
    const chosen = new Map<string, (typeof staff)[number]>();
    for (const id of d.assigneeEmployeeIds) { const e = staff.find(s => s.employeeId === id || s.uid === id); if (!e) throw new Error("BAD_REQUEST: An assignee is not an active employee of your organization"); chosen.set(e.employeeId, e); }
    if (d.department) for (const e of staff.filter(s => s.department === d.department)) chosen.set(e.employeeId, e);
    if (!chosen.size) throw new Error("BAD_REQUEST: Nobody to assign — the department has no active employees");
    if (d.dueDate && d.dueDate < today()) throw new Error("BAD_REQUEST: The deadline is in the past");
    const groupId = db.collection("employee_tasks").doc().id;
    const batch = db.batch();
    for (const e of chosen.values()) {
      batch.set(db.collection("employee_tasks").doc(), {
        organizationId: user.organizationId, assigneeEmployeeId: e.employeeId, assigneeUid: e.uid, assigneeName: dirName(e), department: e.department || "",
        title: d.title, description: d.description, priority: d.priority, status: "pending", progress: 0, dueDate: d.dueDate || null, completionNote: "",
        assignedBy: user.uid, assignedByName: user.name || user.email || "Admin", groupId, assignedToDepartment: d.department || null, history: [],
        createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp()
      });
    }
    await batch.commit();
    await adminAudit(request, user, "task.assign", { targetName: [...chosen.values()].map(dirName).slice(0, 5).join(", ") + (chosen.size > 5 ? ` +${chosen.size - 5}` : ""), details: { title: d.title, assignees: chosen.size, department: d.department || null, groupId } });
    return NextResponse.json({ ok: true, created: chosen.size, groupId }, { status: 201 });
  } catch (e) { return errorResponse(e); }
}
