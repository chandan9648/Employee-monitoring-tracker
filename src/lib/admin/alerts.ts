import "server-only";
import { num } from "@/lib/monitoring/members";
import { addDays, isWorkingDay } from "@/lib/employee/policy";
import { getSettings } from "@/lib/employee/server";
import { type AdminNotification, activeStaff, notifyAdmins } from "@/lib/admin/server";
import { dirName, leaveIndex, liveByEmployee, orgLeaves, orgTasks, summariesInRange, today } from "@/lib/admin/data";

const lastRun = new Map<string, number>();

/**
 * Raises alerts that come from data rather than a single event: yesterday's absences, excessive idle time today,
 * overdue tasks and stale (disconnected) sessions. Idempotent (deterministic keys) and throttled to once per
 * 2 minutes per organization, so it is safe to call whenever an admin opens notifications.
 */
export async function syncAdminAlerts(org: string) {
  if (Date.now() - (lastRun.get(org) || 0) < 120_000) return;
  lastRun.set(org, Date.now());
  const t = today(), y = addDays(t, -1);
  const [staff, settings, sums, live, tasks, leaves] = await Promise.all([activeStaff(org), getSettings(org), summariesInRange(org, y, t), liveByEmployee(org), orgTasks(org), orgLeaves(org, "approved")]);
  const items: { n: AdminNotification; key?: string }[] = [];
  const onLeave = leaveIndex(leaves);

  if (isWorkingDay(y, settings)) {
    const absent = staff.filter(e => !sums.get(e.employeeId)?.get(y) && !onLeave.get(e.employeeId)?.get(y) && (!e.joiningDate || e.joiningDate <= y));
    if (absent.length) items.push({ key: `absent_${y}`, n: { type: "absent", title: `${absent.length} absent on ${y}`, body: absent.slice(0, 6).map(dirName).join(", ") + (absent.length > 6 ? ` +${absent.length - 6} more` : ""), link: `/admin/attendance?date=${y}` } });
  }
  const idleLimit = settings.excessiveIdleMinutes * 60;
  if (idleLimit > 0) for (const e of staff) {
    const idle = num(sums.get(e.employeeId)?.get(t)?.idleSeconds);
    if (idle > idleLimit) items.push({ key: `idle_${e.employeeId}_${t}`, n: { type: "idle", title: "Excessive idle time", body: `${dirName(e)} has ${Math.round(idle / 60)} min idle today (alert above ${settings.excessiveIdleMinutes} min).`, link: "/admin/monitoring", employeeId: e.employeeId, employeeName: dirName(e) } });
  }
  const overdue = tasks.filter(x => x.overdue);
  if (overdue.length) items.push({ key: `overdue_${t}_${overdue.length}`, n: { type: "overdueTask", title: `${overdue.length} overdue task${overdue.length > 1 ? "s" : ""}`, body: overdue.slice(0, 4).map(x => `${x.title} (${x.assigneeName || x.assigneeEmployeeId})`).join("; "), link: "/admin/tasks?status=overdue" } });
  for (const e of staff) {
    const l = live.get(e.employeeId);
    if (l.stale && l.sessionId) items.push({ key: `stale_${l.sessionId}`, n: { type: "disconnected", title: "Session disconnected", body: `${dirName(e)} stopped sending heartbeats${l.lastHeartbeatAt ? ` at ${new Date(l.lastHeartbeatAt).toLocaleTimeString("en-IN", { timeZone: process.env.ORG_TIMEZONE || "Asia/Kolkata", hour: "2-digit", minute: "2-digit" })}` : ""} without signing out.`, link: "/admin/monitoring", employeeId: e.employeeId, employeeName: dirName(e) } });
    if (l.openSessions > 1) items.push({ key: `multi_${e.employeeId}_${t}`, n: { type: "security", title: "Signed in on several devices", body: `${dirName(e)} has ${l.openSessions} active sessions at once.`, link: "/admin/monitoring", employeeId: e.employeeId, employeeName: dirName(e) } });
  }
  await notifyAdmins(org, items);
}
