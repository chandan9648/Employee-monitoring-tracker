/** Feature descriptions shown on the landing and features pages (only things the product actually does). */
export const FEATURES: { icon: string; title: string; body: string; points: string[] }[] = [
  { icon: "schedule", title: "Automatic attendance", body: "Sign-in, sign-out, late arrivals, early departures and worked hours recorded per shift.", points: ["Shift & holiday calendars", "Attendance corrections with approval", "Overtime and half-day rules"] },
  { icon: "location_on", title: "GPS office verification", body: "Work sessions start only inside your office geofence when you switch it on.", points: ["Configurable radius & accuracy", "Per-session verification record", "Off by default"] },
  { icon: "monitoring", title: "Live activity monitoring", body: "Active and idle time while employees are signed in — counts only, never keystrokes or screenshots.", points: ["Idle reminders & timeouts", "Break tracking with limits", "Session history per device"] },
  { icon: "task_alt", title: "Tasks & teams", body: "Assign tasks to people, departments or teams; managers and tech leads see their own team.", points: ["Priorities & deadlines", "Progress updates", "Team-lead views"] },
  { icon: "event_busy", title: "Leave management", body: "Leave requests, approvals and balances by leave type.", points: ["Casual, sick & paid leave", "Configurable yearly quotas", "Approval notifications"] },
  { icon: "insights", title: "Reports & analytics", body: "Attendance, activity, productivity and department reports with CSV/PDF export.", points: ["Performance scoring", "Department comparisons", "Scheduled data retention"] },
  { icon: "admin_panel_settings", title: "Roles & permissions", body: "Super Admin, HR, Manager, Tech and Employee roles with an editable permission matrix.", points: ["Invitation-only accounts", "Full audit log", "Per-organization isolation"] },
  { icon: "credit_card", title: "Simple company billing", body: "One subscription per company, billed monthly or yearly through Razorpay.", points: ["UPI AutoPay, cards, e-mandate", "Upgrade or downgrade any time", "Your data is never deleted on cancel"] }
];
