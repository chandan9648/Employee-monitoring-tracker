// Report identifiers shared by the client (pickers) and the server (validation, builders).
export const REPORT_KEYS = ["attendance", "login_logout", "working_hours", "activity", "interactions", "breaks", "leave", "tasks", "productivity", "department"] as const;
export type ReportKey = (typeof REPORT_KEYS)[number];
export const REPORT_META: Record<ReportKey, { label: string; icon: string; description: string }> = {
  attendance: { label: "Attendance", icon: "event_available", description: "Daily status, first login, last logout, late / early, worked hours and overtime per employee." },
  login_logout: { label: "Login / logout", icon: "login", description: "Every session with login, logout, end reason, duration and device." },
  working_hours: { label: "Working hours", icon: "schedule", description: "Days worked, total, active, idle, average per day and overtime." },
  activity: { label: "Activity monitoring", icon: "monitoring", description: "Active vs idle time, hidden-tab time and most used CRM module." },
  interactions: { label: "Mouse & keyboard", icon: "mouse", description: "Click, keyboard and scroll counts. Counts only — never what was typed." },
  breaks: { label: "Breaks", icon: "coffee", description: "Breaks by type, total break time and days over the daily limit." },
  leave: { label: "Leave", icon: "beach_access", description: "Leave requests overlapping the range with status and decision." },
  tasks: { label: "Task completion", icon: "task_alt", description: "Tasks due in the range with status, progress and completion." },
  productivity: { label: "Productivity", icon: "insights", description: "Transparent score from attendance, active share, hours and tasks." },
  department: { label: "Department-wise", icon: "corporate_fare", description: "Headcount, attendance, hours, activity, tasks and leave per department." }
};
