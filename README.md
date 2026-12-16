# CRM Employee Monitoring (Next.js + Firebase)

Enterprise-oriented CRM-only employee activity monitoring starter.

## Included
- Next.js App Router, TypeScript, Tailwind CSS v4.
- Firebase client authentication and Firebase Admin token verification.
- Session start, heartbeat, activity batch and session end API routes.
- Browser-only activity counts: mouse clicks, double clicks, keyboard interaction counts and scroll events.
- Idle/visibility detection; no typed text, key values, form contents, screenshots or mouse coordinates are collected.
- Admin overview UI, employee activity page, basic Firestore data model and security rules.
- Server-side validation, session ownership checks, idempotency and role/organization checks.

## Important production notes
This is a starter implementation, not a certified workforce surveillance product. Notify employees, obtain appropriate acknowledgement, publish a monitoring policy, set retention periods and restrict access. Do not use click counts as a standalone productivity score. Browser monitoring cannot reliably detect exact OS logout, computer sleep or browser-close time; missing heartbeats are treated as a connection gap and reconciled as such.

The demo authorization expects custom Firebase claims:
- `role`: `admin`, `hr`, `manager`, or `employee`
- `organizationId`: tenant identifier
- `employeeId`: employee identifier (optional fallback to Firebase UID)

Set claims using a trusted admin-only provisioning process. Never allow users to set their own claims.

## Setup
1. Create a Firebase project and register a Web app.
2. Enable the sign-in provider you use (Email/Password is supported by the sign-in screen).
3. Create a Firestore database.
4. Copy `.env.example` to `.env.local` and fill client config.
5. Create a service account in Firebase Project Settings > Service accounts. Add its project ID, client email and private key to `.env.local`. Keep these secrets server-only.
6. Install and run:

```bash
npm install
npm run dev
```

7. Open http://localhost:3000.

## Firestore collections
`employees`, `employee_sessions`, `activity_batches`, `activity_summaries`, `attendance`, `employee_breaks`, `employee_tasks`, `leave_requests`, `attendance_corrections`, `notifications`, `support_tickets`, `audit_logs`, `monitoring_settings`.

Document IDs are generated server-side and all timestamps are server timestamps. The browser never touches Firestore directly: `firestore.rules` is deny-all, and every read/write goes through an API route that verifies the ID token (with revocation check) and takes `organizationId` / `employeeId` from the custom claims, never from the request.

Deploy rules and indexes with the Firebase CLI:

```bash
firebase deploy --only firestore:rules,firestore:indexes
```

Composite indexes (in `firestore.indexes.json`):
- `employee_sessions (organizationId, employeeId, loginAt desc)` — session history
- `employee_sessions (organizationId, status, lastHeartbeatAt desc)` — admin live view
- `activity_batches (organizationId, employeeId, intervalStart desc)` — activity timeline
- `notifications (organizationId, employeeId, createdAt desc)` — notification list

If one is missing, the page shows a "create index" link; open it, wait 1–2 minutes, reload.

## Pages
- `/` sign-in (redirects to the right area after sign-in)
- **Employee self-service panel** (roles `employee`, `manager`), in sidebar order:
  `/me` Dashboard · `/me/attendance` My Attendance (calendar, day details, correction requests) · `/me/activity` My Activity (hourly chart, minute timeline, modules, sessions) · `/me/hours` Working Hours · `/me/breaks` Break Management (lunch / tea / personal with limits) · `/me/tasks` My Tasks (update status, progress, note) · `/me/leave` Leave Management (balances, apply, cancel pending) · `/me/performance` My Performance (daily / weekly / monthly, with how each figure is calculated) · `/me/notifications` Notifications · `/me/profile` My Profile (phone, photo, password, active devices, log out everywhere) · `/me/support` Help & Support (tickets, HR contact, FAQ)
- Admin / HR: `/admin`, `/admin/employees`, `/admin/employees/[uid]`, `/admin/attendance`, `/admin/profile`
- Light/dark theme toggle in the top bar (saved per browser).

## API routes
All routes require `Authorization: Bearer <Firebase ID token>`. Employee routes accept roles `employee`/`manager` and only ever return the caller's own data; admin routes require `admin` or `hr`. Request bodies are validated with Zod; sensitive actions are written to `audit_logs`.
- Monitoring: `POST /api/monitoring/session/{start,heartbeat,end}`, `GET /api/monitoring/session/current`, `POST /api/monitoring/activity/batch`
- Employee:
  - `GET /api/employee/dashboard`
  - `GET, PATCH /api/employee/profile` (PATCH: `phone`, `photo` only — role, organization and department are ignored)
  - `GET /api/employee/attendance?month=YYYY-MM`, `POST /api/employee/attendance/correction`
  - `GET /api/employee/activity?date=&hour=`, `GET /api/employee/sessions?preset=`, `DELETE /api/employee/sessions` (log out from all devices)
  - `POST /api/employee/breaks/start`, `POST /api/employee/breaks/end`, `GET /api/employee/breaks`
  - `GET /api/employee/tasks`, `PATCH /api/employee/tasks/[id]` (status / progress / note only)
  - `GET, POST /api/employee/leave`, `DELETE /api/employee/leave/[id]` (cancel a pending request)
  - `GET, PATCH, POST /api/employee/notifications`, `PATCH /api/employee/notifications/[id]`
  - `GET /api/employee/performance?view=daily|weekly|monthly`
  - `GET, POST /api/employee/support`
- Admin profile summary: `GET /api/me/summary`
- Admin: `GET/POST/PATCH /api/admin/employees`, `GET /api/admin/employees/[uid]`, `GET /api/admin/attendance`, `GET /api/admin/monitoring/overview`

Daily totals are kept in `activity_summaries` (one doc per employee per day, bucketed in `ORG_TIMEZONE`, default `Asia/Kolkata`), so reports read one document per day.

## Organization policy (`monitoring_settings/{organizationId}`)
Optional; any field left out uses the default shown.

```json
{
  "shift": { "start": "09:30", "end": "18:30", "lateGraceMinutes": 15, "earlyLeaveGraceMinutes": 15 },
  "workingDays": [1, 2, 3, 4, 5, 6],
  "holidays": ["2026-01-26"],
  "presentMinHours": 6,
  "expectedDailyHours": 8,
  "leavePolicy": { "casual": 12, "sick": 10, "paid": 15 },
  "breakLimits": { "lunch": 45, "tea": 15, "personal": 15, "dailyTotal": 75 },
  "idleReminderMinutes": 10,
  "hrContact": { "name": "HR Desk", "email": "hr@example.com", "phone": "+91 ..." }
}
```
`workingDays` uses 0 = Sunday. An employee can have a personal `leaveQuota` (same shape as `leavePolicy`), `joiningDate` (YYYY-MM-DD) and `reportingManager` on their `employees/{uid}` doc.

## Data that HR / managers create
The employee panel only reads and updates these; there is no admin screen for them yet, so create or review them in the Firebase console (or a future admin tool):
- **Task** — `employee_tasks/{auto}`: `organizationId`, `assigneeEmployeeId`, `title`, `description`, `priority` (low|medium|high|urgent), `status` (pending), `progress` (0), `dueDate` (YYYY-MM-DD), `assignedByName`, `createdAt`. Employees can't reassign or edit the title.
- **Leave decision** — on `leave_requests/{id}` set `status` to `approved` or `rejected`, plus `decidedAt` (timestamp) and optional `decisionNote`. The employee is notified on their next visit.
- **Attendance correction** — on `attendance_corrections/{id}` set `status` (approved|rejected), `reviewedAt`, `reviewedBy`, `reviewNote`, and fix the matching `attendance` doc.
- **Support ticket** — on `support_tickets/{id}` set `status` (in_progress|resolved|closed) and `response`.

## Checks
```bash
npm run typecheck   # tsc --noEmit
npx eslint src
npm test            # node --test (attendance / leave / performance rules)
NEXT_DIST_DIR=.next-build npm run build   # production build next to a running dev server
```

## First admin
Claims can't be set from the Firebase Console. Bootstrap the first admin with:

```bash
node scripts/set-claims.mjs <email> admin <organizationId>
```

After that, admins add everyone else from the dashboard's "Add employee" button.

All routes require `Authorization: Bearer <Firebase ID token>`. Admin routes require `admin` or `hr`; manager-specific team scoping must be added before production if managers are enabled.

## Production hardening checklist
- Implement manager team-scope authorization and employee provisioning.
- Configure Firestore rules and test them with the Firebase Emulator Suite.
- Add App Check, rate limits/WAF, alerting and structured logs.
- Add scheduled stale-session reconciliation (Cloud Scheduler + Cloud Functions or Cloud Tasks).
- Add retention/deletion jobs and export permissions.
- Add CSRF/origin policy if using cookie-based auth; this starter uses bearer tokens.
- Review Indian privacy/employment obligations with counsel.
- Run load tests and validate Firestore indexes/costs.
