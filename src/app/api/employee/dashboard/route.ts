import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/firebase/admin";
import { requireEmployee } from "@/lib/monitoring/auth";
import { errorResponse } from "@/lib/monitoring/http";
import { toMs } from "@/lib/monitoring/members";
import { OPEN_STATUSES, publicSession } from "@/lib/monitoring/sessions";
import { orgDateParts } from "@/lib/monitoring/summary";
import { attendancePercent, focusRatio } from "@/lib/employee/policy";
import { attendanceDays, datesUpTo, getProfile, getEmployeeSettings, leaveBalance, listLeaves, listTasks, monthOf, syncNotifications } from "@/lib/employee/server";

// Everything the employee dashboard shows, for the signed-in employee only.
export async function GET(request: NextRequest) {
  try {
    const user = await requireEmployee(request);
    const today = orgDateParts(new Date()).date;
    const [profile, settings, tasks, leaves] = await Promise.all([getProfile(user), getEmployeeSettings(user), listTasks(user), listLeaves(user)]);
    await syncNotifications(user, settings, tasks, leaves).catch(e => console.error("notification sync failed", e));

    const [month, sessionSnap, notifSnap] = await Promise.all([
      attendanceDays(user, datesUpTo(monthOf(today), today), settings, leaves),
      profile.currentSessionId ? db.collection("employee_sessions").doc(profile.currentSessionId).get() : null,
      db.collection("notifications").where("organizationId", "==", user.organizationId).where("employeeId", "==", user.employeeId).where("read", "==", false).limit(50).get()
    ]);
    const todayRow = month.find(d => d.date === today)!;
    const s = sessionSnap?.data();
    const session = s && OPEN_STATUSES.includes(s.status) ? publicSession(sessionSnap!.id, s) : null;
    const unread = notifSnap.docs.map(d => ({ id: d.id, ...d.data(), createdAt: toMs(d.data().createdAt) }) as { id: string; type: string; title: string; body: string; link: string | null; createdAt: number | null })
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    const { leaveQuota, currentSessionId: _c, ...publicProfile } = profile;
    void _c;
    return NextResponse.json({
      profile: publicProfile,
      shift: settings.shift,
      session,
      today: { ...todayRow, focusRatio: focusRatio(todayRow.activeSeconds, todayRow.idleSeconds) },
      attendance: {
        percent: attendancePercent(month.map(d => d.status)), month: monthOf(today),
        present: month.filter(d => d.status === "present").length, halfDay: month.filter(d => d.status === "half_day").length,
        absent: month.filter(d => d.status === "absent").length, leave: month.filter(d => d.status === "leave").length,
        late: month.filter(d => d.lateMinutes > 0).length
      },
      tasks: {
        pending: tasks.filter(t => t.status === "pending").length, inProgress: tasks.filter(t => t.status === "in_progress").length,
        completed: tasks.filter(t => t.status === "completed").length,
        upcoming: tasks.filter(t => t.status !== "completed").slice(0, 5)
      },
      leave: leaveBalance(leaves, settings, leaveQuota, today.slice(0, 4)),
      notifications: { unread: unread.length, recent: unread.slice(0, 5) }
    });
  } catch (e) { return errorResponse(e); }
}
