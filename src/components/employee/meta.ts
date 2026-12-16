/** Material Symbol for each notification type. */
export const notifIcon = (type: string) => ({
  login: "login", disconnected: "wifi_off", idle: "hourglass_empty", break: "coffee", attendance: "event_available",
  leave: "beach_access", task: "task_alt", deadline: "alarm", report: "summarize", support: "support_agent"
}[type] || "notifications");

export const PRIORITY_META: Record<string, { label: string; cls: string }> = {
  urgent: { label: "Urgent", cls: "bg-rose-500/10 text-rose-600 dark:text-rose-300" },
  high: { label: "High", cls: "bg-orange-500/10 text-orange-600 dark:text-orange-300" },
  medium: { label: "Medium", cls: "bg-blue-500/10 text-blue-600 dark:text-blue-300" },
  low: { label: "Low", cls: "bg-slate-500/10 text-slate-600 dark:text-slate-300" }
};

export const hoursFmt = (seconds: number) => `${Math.round(seconds / 360) / 10}h`;
