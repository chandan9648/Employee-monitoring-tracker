import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { db } from "@/lib/firebase/admin";
import { requireEmployee } from "@/lib/monitoring/auth";
import { errorResponse } from "@/lib/monitoring/http";
import { rateLimitUser } from "@/lib/monitoring/rate-limit";
import { attendanceDays, audit, getSettings, toTask } from "@/lib/employee/server";
import { directory } from "@/lib/admin/server";
import { today } from "@/lib/admin/data";
import { zodError } from "@/lib/admin/schemas";
import { TEAM_LEAD_ROLES } from "@/lib/admin/permissions";
import { teamMemberUids } from "@/lib/organization/core";
import { teamTaskSchema } from "@/lib/organization/schemas";
import { teamsLedBy } from "@/lib/organization/server";

/** Managers and Tech leads only, and only for the teams they lead (never the whole organization). */
async function leadContext(request: NextRequest) {
  const user = await requireEmployee(request);
  if (!(TEAM_LEAD_ROLES as string[]).includes(user.role)) throw new Error("FORBIDDEN");
  const teams = await teamsLedBy(user.organizationId, user.uid);
  const dir = await directory(user.organizationId);
  const ids = new Set(teamMemberUids(teams));
  ids.delete(user.uid);
  const members = dir.filter(e => ids.has(e.uid) && e.active);
  return { user, teams, members };
}

/** Teams the caller leads: members with today's attendance and their open tasks. */
export async function GET(request: NextRequest) {
  try {
    const { user, teams, members } = await leadContext(request);
    const date = today();
    const settings = await getSettings(user.organizationId);
    const att = await Promise.all(members.map(m => attendanceDays({ uid: m.uid, employeeId: m.employeeId, organizationId: user.organizationId, role: m.role }, [date], settings, []).then(r => r[0])));
    const byEmp = new Map<string, { open: number; overdue: number }>();
    const empIds = members.map(m => m.employeeId);
    for (let i = 0; i < empIds.length; i += 30) {
      const snap = await db.collection("employee_tasks").where("organizationId", "==", user.organizationId).where("assigneeEmployeeId", "in", empIds.slice(i, i + 30)).get();
      for (const d of snap.docs) {
        const t = toTask(d.id, d.data());
        if (t.status === "completed") continue;
        const c = byEmp.get(d.data().assigneeEmployeeId) || { open: 0, overdue: 0 };
        c.open++; if (t.dueDate && t.dueDate < date) c.overdue++;
        byEmp.set(d.data().assigneeEmployeeId, c);
      }
    }
    return NextResponse.json({
      date,
      teams: teams.map(t => ({ id: t.id, name: t.name, description: t.description, department: t.department, memberUids: t.memberUids.filter(u => members.some(m => m.uid === u)) })),
      members: members.map((m, i) => ({
        uid: m.uid, employeeId: m.employeeId, name: m.name || m.email, designation: m.designation, department: m.department, role: m.role,
        today: att[i] ? { status: att[i].status, checkInAt: att[i].checkInAt, checkOutAt: att[i].checkOutAt, lateMinutes: att[i].lateMinutes, workedSeconds: att[i].workedSeconds } : null,
        tasks: byEmp.get(m.employeeId) || { open: 0, overdue: 0 }
      }))
    });
  } catch (e) { return errorResponse(e); }
}

/** A team lead assigns a task to members of their own teams (validated server-side). */
export async function POST(request: NextRequest) {
  try {
    const { user, members } = await leadContext(request);
    rateLimitUser(user.uid, "employeeWrite");
    const parsed = teamTaskSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: zodError(parsed.error) }, { status: 400 });
    const d = parsed.data;
    const chosen = [...new Set(d.assigneeUids)].map(uid => members.find(m => m.uid === uid));
    if (chosen.some(m => !m)) throw new Error("FORBIDDEN");
    if (d.dueDate && d.dueDate < today()) throw new Error("BAD_REQUEST: The deadline is in the past");
    const groupId = db.collection("employee_tasks").doc().id;
    const batch = db.batch();
    for (const e of chosen as NonNullable<(typeof chosen)[number]>[]) {
      batch.set(db.collection("employee_tasks").doc(), {
        organizationId: user.organizationId, assigneeEmployeeId: e.employeeId, assigneeUid: e.uid, assigneeName: e.name || e.email, department: e.department || "",
        title: d.title, description: d.description, priority: d.priority, status: "pending", progress: 0, dueDate: d.dueDate || null, completionNote: "",
        assignedBy: user.uid, assignedByName: user.name || user.email || "Team lead", assignedByRole: user.role, groupId, assignedToDepartment: null, history: [],
        createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp()
      });
    }
    await batch.commit();
    await audit(user, "task.assign_team", { title: d.title, assignees: chosen.length, groupId });
    return NextResponse.json({ ok: true, created: chosen.length }, { status: 201 });
  } catch (e) { return errorResponse(e); }
}
