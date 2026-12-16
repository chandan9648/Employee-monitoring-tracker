import { NextRequest, NextResponse } from "next/server";
import { requireEmployee } from "@/lib/monitoring/auth";
import { errorResponse } from "@/lib/monitoring/http";
import { listTasks } from "@/lib/employee/server";

// Tasks assigned to the caller. Employees can't create or reassign tasks.
export async function GET(request: NextRequest) {
  try {
    const user = await requireEmployee(request);
    const tasks = await listTasks(user);
    const done = tasks.filter(t => t.status === "completed").length;
    return NextResponse.json({
      tasks,
      counts: { total: tasks.length, pending: tasks.filter(t => t.status === "pending").length, inProgress: tasks.filter(t => t.status === "in_progress").length, completed: done },
      completionRate: tasks.length ? Math.round((done / tasks.length) * 1000) / 10 : null
    });
  } catch (e) { return errorResponse(e); }
}
