export type SessionStatus = "active" | "idle" | "disconnected" | "ended";
export type ActivityCounters = {
  leftClicks: number; rightClicks: number; doubleClicks: number;
  keyboardInteractions: number; scrollEvents: number;
};
export type MonitoringRole = "admin" | "hr" | "manager" | "employee";
