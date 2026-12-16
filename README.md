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
- `employee_sessions`
- `activity_batches`
- `activity_summaries`
- `attendance`
- `employee_breaks`
- `audit_logs`
- `monitoring_settings`

Document IDs are generated server-side. All timestamps are server timestamps.

## Pages
- `/` sign-in (redirects to the right area after sign-in)
- Employee / manager: `/me` dashboard (session timer, start/end break, today), `/me/history`, `/me/profile`
- Admin / HR: `/admin` overview, `/admin/employees`, `/admin/employees/[uid]`, `/admin/attendance`, `/admin/profile`
- Light/dark theme toggle in the top bar (saved per browser).

## API routes
All routes require `Authorization: Bearer <Firebase ID token>`. Admin routes require `admin` or `hr`.
- Monitoring: `POST /api/monitoring/session/{start,heartbeat,end}`, `GET /api/monitoring/session/current`, `POST /api/monitoring/activity/batch`, `POST /api/monitoring/break`
- Self: `GET /api/me/summary?preset=today|yesterday|7d|30d` or `?from=YYYY-MM-DD&to=YYYY-MM-DD`
- Admin: `GET/POST/PATCH /api/admin/employees`, `GET /api/admin/employees/[uid]`, `GET /api/admin/attendance`, `GET /api/admin/monitoring/overview`

Daily totals are kept in `activity_summaries` (one doc per employee per day, bucketed in `ORG_TIMEZONE`, default `Asia/Kolkata`), so reports read one document per day. Session history needs the `employee_sessions (organizationId, employeeId, loginAt desc)` index from `firestore.indexes.json`; the app shows a create-index link if it is missing.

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
