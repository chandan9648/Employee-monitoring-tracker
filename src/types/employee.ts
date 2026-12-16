// Response shapes of /api/employee/* routes.
import type { Member } from "@/types/api";

export type Shift = { start: string; end: string; lateGraceMinutes: number; earlyLeaveGraceMinutes: number };
export type DayStatus = "present" | "half_day" | "absent" | "leave" | "weekend" | "holiday" | "upcoming" | "in_progress";
export type BreakType = "lunch" | "tea" | "personal";
export type LeaveType = "casual" | "sick" | "paid";

export type Profile = Member & { joiningDate: string | null; reportingManager: string | null; photo: string | null };

export type AttendanceDay = {
  date: string; status: DayStatus; workingDay: boolean; checkInAt: number | null; checkOutAt: number | null;
  lateMinutes: number; earlyMinutes: number; sessions: number;
  activeSeconds: number; idleSeconds: number; breakSeconds: number; workedSeconds: number; leaveType: LeaveType | null;
};

export type Task = {
  id: string; title: string; description: string; priority: "low" | "medium" | "high" | "urgent"; status: "pending" | "in_progress" | "completed";
  progress: number; dueDate: string | null; completionNote: string; assignedByName: string; createdAt: number | null; updatedAt: number | null; completedAt: number | null;
  history: { at: number; status: string; progress: number; note: string }[];
};

export type Leave = { id: string; type: LeaveType; from: string; to: string; halfDay: boolean; days: number; reason: string; status: "pending" | "approved" | "rejected" | "cancelled"; createdAt: number | null; decidedAt: number | null; decisionNote: string | null };
export type LeaveBalance = { type: LeaveType; total: number; used: number; pending: number; available: number };

export type AppNotification = { id: string; type: string; title: string; body: string; link: string | null; read: boolean; createdAt: number | null };

export type Dashboard = {
  profile: Profile; shift: Shift;
  session: { id: string; status: string; loginAt: number | null; breakStartedAt: number | null; breakType: BreakType | null } | null;
  today: AttendanceDay & { focusRatio: number | null };
  attendance: { percent: number | null; month: string; present: number; halfDay: number; absent: number; leave: number; late: number };
  tasks: { pending: number; inProgress: number; completed: number; upcoming: Task[] };
  leave: LeaveBalance[];
  notifications: { unread: number; recent: Omit<AppNotification, "read">[] };
};

export type PerfResp = {
  view: "daily" | "weekly" | "monthly"; from: string; to: string; expectedDailyHours: number;
  series: { key: string; label: string; workedSeconds: number; activeSeconds: number; idleSeconds: number; breakSeconds: number; daysWorked: number; avgPerDaySeconds: number; attendancePercent: number | null; focusRatio: number | null }[];
  totals: { workedSeconds: number; activeSeconds: number; idleSeconds: number; breakSeconds: number; daysWorked: number; avgPerDaySeconds: number; focusRatio: number | null; attendancePercent: number | null; clicks: number; keys: number };
  tasks: { total: number; completed: number; completionRate: number | null; onTimeRate: number | null };
  modules: { name: string; activeSeconds: number }[];
};
