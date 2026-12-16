// Response shapes of the app's own API routes, shared by pages.

export type Member = {
  uid: string; employeeId: string; email: string; name: string; department: string; designation: string; phone: string;
  role: string; disabled: boolean; createdAt: string; lastSignInAt: string | null;
};
export type DaySummary = {
  activeSeconds: number; idleSeconds: number; breakSeconds: number; hiddenSeconds: number;
  clicks: number; keyboardInteractions: number; scrollEvents: number; breaks: number;
  firstActivityAt: number | null; lastActivityAt: number | null;
};
export type LiveStatus = { status: string; lastSeenAt: number | null; loginAt: number | null; breakStartedAt: number | null };
export type EmployeeRow = Member & { live: LiveStatus; today: DaySummary };

export type SessionRow = {
  id: string; status: string; loginAt: number | null; lastHeartbeatAt: number | null; logoutAt: number | null; logoutReason: string | null;
  device: { browser?: string; os?: string; deviceType?: string } | null;
  totalActiveSeconds: number; totalIdleSeconds: number; totalBreakSeconds: number; totalClicks: number; totalKeyboardInteractions: number;
};
export type ActivityReport = {
  employee: Member;
  range: { from: string; to: string; timezone: string; granularity: "hour" | "day" };
  totals: { activeSeconds: number; idleSeconds: number; breakSeconds: number; hiddenSeconds: number; leftClicks: number; rightClicks: number; doubleClicks: number; keyboardInteractions: number; scrollEvents: number; breaks: number; daysWorked: number };
  firstActivityAt: number | null; lastActivityAt: number | null;
  series: { label: string; date?: string; active: number; idle: number; clicks: number; keys: number }[];
  modules: { name: string; activeSeconds: number }[];
  sessions: SessionRow[];
  sessionsError: { error: string; indexUrl?: string } | null;
};
export type AttendanceRow = DaySummary & { uid: string; name: string; email: string; department: string; role: string; disabled: boolean; present: boolean };
