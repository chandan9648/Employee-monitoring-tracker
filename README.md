# Work Pulse Analyzer (Next.js + Firebase)

Multi-tenant SaaS employee monitoring CRM: every company registers its own isolated organization workspace.

## Included
- Next.js App Router, TypeScript, Tailwind CSS v4.
- Firebase client authentication and Firebase Admin token verification.
- Multi-tenant organizations: public signup, Super Admin owner, invitations, teams, Manager/Tech team views — see *Multi-tenant organizations*.
- Company-based SaaS subscriptions with Razorpay (plans, trial, Checkout, webhooks, employee limits, platform console) — see *Subscriptions & billing*.
- Session start, heartbeat, activity batch and session end API routes.
- Browser-only activity counts: mouse clicks, double clicks, keyboard interaction counts and scroll events.
- Idle/visibility detection; no typed text, key values, form contents, screenshots or mouse coordinates are collected.
- Enterprise admin console (super admin / admin / HR): dashboard, employee management, live monitoring, attendance, breaks, tasks, leave, performance, departments, reports & exports, notifications, roles & permissions, audit logs, system settings.
- Employee self-service panel, Firestore data model and deny-all security rules.
- Server-side validation, session ownership checks, idempotency and role/organization checks.

## Important production notes
This is a starter implementation, not a certified workforce surveillance product. Notify employees, obtain appropriate acknowledgement, publish a monitoring policy, set retention periods and restrict access. Do not use click counts as a standalone productivity score. Browser monitoring cannot reliably detect exact OS logout, computer sleep or browser-close time; missing heartbeats are treated as a connection gap and reconciled as such.

The demo authorization expects custom Firebase claims:
- `role`: `super_admin`, `admin`, `hr`, `manager`, `tech`, or `employee`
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
`employees`, `employee_sessions`, `activity_batches`, `activity_summaries`, `attendance`, `employee_breaks`, `employee_tasks`, `leave_requests`, `attendance_corrections`, `notifications`, `support_tickets`, `audit_logs`, `monitoring_settings`, and for the admin panel `company_settings`, `departments`, `holidays`, `shifts`.

Document IDs are generated server-side and all timestamps are server timestamps. The browser never touches Firestore directly: `firestore.rules` is deny-all, and every read/write goes through an API route that verifies the ID token (with revocation check) and takes `organizationId` / `employeeId` / role from the custom claims, never from the request. Because of this, "real-time" admin screens poll the API (Live Monitoring every 5–30 s, selectable) instead of using client listeners.

Deploy rules and indexes with the Firebase CLI:

```bash
firebase deploy --only firestore:rules,firestore:indexes
```

All composite indexes are in `firestore.indexes.json` (sessions, activity batches, summaries and attendance by org + date, audit logs by org/category/actor + time, admin notifications). If one is missing, the page shows a "create index" link; open it, wait 1–2 minutes, reload.

## Pages
- Public: `/` landing, `/features`, `/pricing`, `/login`, `/signup`, `/forgot-password`, `/invite`, `/terms`, `/privacy`
- **Employee self-service panel** (roles `employee`, `manager`, `tech`; `/me/team` for Manager/Tech team leads), in sidebar order:
  `/me` Dashboard · `/me/attendance` · `/me/activity` · `/me/hours` · `/me/breaks` · `/me/tasks` · `/me/leave` · `/me/performance` · `/me/notifications` · `/me/profile` · `/me/support`
- **Admin console** (roles `super_admin`, `admin`, `hr`; each menu item is shown only with its permission):
  - MAIN: `/admin` Dashboard · `/admin/employees` Employee Management (+ `/admin/employees/[uid]` profile with attendance calendar, activity timeline, sessions, leave) · `/admin/monitoring` Live Monitoring · `/admin/attendance` Attendance Management (daily, monthly matrix, corrections, reports) · `/admin/breaks` Break Management
  - WORKFORCE: `/admin/tasks` · `/admin/leaves` · `/admin/performance` · `/admin/departments`
  - REPORTS: `/admin/reports` Reports & Analytics (10 report types with preview) · `/admin/exports` Export Center (Excel / CSV / PDF + export history)
  - SYSTEM: `/admin/notifications` · `/admin/roles` Roles & Permissions · `/admin/audit` Audit Logs · `/admin/settings` System Settings · `/admin/profile`
- Global search (Ctrl+K), collapsible sidebar, light/dark theme.

## API routes
All routes require `Authorization: Bearer <Firebase ID token>` and validate bodies with Zod. Sensitive actions are written to `audit_logs`.
- Monitoring (tracker): `POST /api/monitoring/session/{start,heartbeat,end}`, `GET /api/monitoring/session/current`, `POST /api/monitoring/activity/batch`
- Employee (own data only): `/api/employee/{dashboard,profile,attendance,attendance/correction,activity,sessions,breaks,breaks/start,breaks/end,tasks,tasks/[id],leave,leave/[id],notifications,notifications/[id],performance,support}`
- Admin (every route checks a permission server-side):
  - `GET /api/admin/me`, `GET /api/admin/dashboard`
  - `GET, POST /api/admin/employees` · `GET, PATCH, DELETE /api/admin/employees/[uid]` · `POST /api/admin/employees/[uid]/reset` · `POST /api/admin/employees/sync`
  - `GET /api/admin/monitoring/{overview,employees,activity,sessions}`
  - `GET /api/admin/attendance?view=daily|monthly` · `PATCH /api/admin/attendance/[id]` · `GET /api/admin/attendance/corrections` · `PATCH /api/admin/attendance/corrections/[id]` · `GET /api/admin/attendance/reports`
  - `GET /api/admin/breaks`, `GET /api/admin/breaks/reports`
  - `GET, POST /api/admin/tasks` · `PATCH, DELETE /api/admin/tasks/[id]`
  - `GET /api/admin/leaves` · `PATCH /api/admin/leaves/[id]`
  - `GET /api/admin/performance`
  - `GET /api/admin/reports` (preview) · `POST /api/admin/reports/export` (file) · `GET /api/admin/reports/export` (history)
  - `GET, POST /api/admin/departments` · `PATCH, DELETE /api/admin/departments/[id]`
  - `GET, POST /api/admin/holidays` · `DELETE /api/admin/holidays/[id]` · `GET, POST /api/admin/shifts` · `PATCH, DELETE /api/admin/shifts/[id]`
  - `GET, PATCH /api/admin/settings` · `POST /api/admin/settings/retention`
  - `GET, PATCH /api/admin/roles` · `GET, POST /api/admin/audit-logs` · `GET, PATCH /api/admin/notifications` · `PATCH /api/admin/notifications/[id]`

Daily totals are kept in `activity_summaries` (one doc per employee per day, bucketed in `ORG_TIMEZONE`, default `Asia/Kolkata`).

## Roles & permissions
| Role | Area | Default permissions |
|---|---|---|
| `super_admin` | admin console | everything |
| `admin` | admin console | everything (a Super Admin can narrow it) |
| `hr` | admin console | employees, attendance, breaks, leave, tasks, reports (an Admin or Super Admin can change it) |
| `manager`, `tech` | employee panel | own data + My Team for teams they lead |
| `employee` | employee panel | own data only |

Per-organization overrides live in `company_settings/{org}.rolePermissions` and are edited on Roles & Permissions. Rules enforced on the server: only roles strictly below your own can be edited, and only accounts strictly below your own can be created, edited, reset, deactivated or deleted (Super Admin manages admins); you can only grant permissions you hold; nobody can change their own role or permissions; leave can't be self-approved. Role changes revoke the user's tokens so they take effect on the next request.

## Security
- ID tokens verified (with revocation check) on every API; role and organization come from custom claims only.
- Organization isolation on every query and document read.
- **Rate limits** (per minute, in-memory per server instance): 900 per IP, 300 per user, 240 admin requests, 30 employee writes, 20 sensitive admin actions (create employee, password reset, role changes), 10 exports. Responses are `429` with `Retry-After`. With several instances, add an edge/WAF limit as well.
- **App Check** (optional): set `NEXT_PUBLIC_RECAPTCHA_SITE_KEY` to send App Check tokens, then `APP_CHECK_ENFORCE=true` to require them.
- Audit logs have no update or delete endpoint; rules deny client access.
- Nobody edits or approves their own attendance, corrections or leave.
- Security headers on every response: `X-Frame-Options: DENY` / `frame-ancestors none`, `nosniff`, strict referrer, Permissions-Policy, HSTS; API responses are `no-store`.
- Exports need `reports.export`, are rate-limited and audit-logged with their filters. CSV cells are protected against formula injection.
- The tracker never records typed text, passwords, form contents or screenshots — only counts and active/idle time.

## Office GPS verification (optional)
System Settings → Locations & GPS: office latitude/longitude (or "Use my current location"), allowed radius (default 100 m), maximum GPS accuracy (default 50 m), on/off switch and a map preview. Stored in `company_settings/{org}.geofence`.

When it is on, starting a new work session (`POST /api/monitoring/session/start`, which also records check-in) requires a fresh server-side verification:
1. The employee panel shows the verification screen and reads one position with `navigator.geolocation.getCurrentPosition()` (no background tracking).
2. `POST /api/employee/location` (`{ latitude, longitude, accuracy }`, Zod-validated) computes the Haversine distance on the server and returns `verified`, `outside_radius` or `low_accuracy`. Distance and status are never taken from the client.
3. The result is logged in `location_verifications` (employee, time, accuracy, distance, status — not the raw coordinates) and kept on `employees/{uid}.locationCheck`.
4. Session start accepts only a `verified` result younger than 10 minutes and consumes it (single use) inside its transaction; otherwise it answers `428 LOCATION_REQUIRED` and the screen asks again.

Resuming an already open session (page reload) doesn't ask again; a new session (next login, after an idle timeout) does. When the switch is off, login works exactly as before. Browser GPS is approximate and can be spoofed on a compromised device; treat it as a deterrent, not proof. Geolocation only works over HTTPS (or localhost).

## Data retention
Detailed activity samples (`activity_batches`) older than the retention period (System Settings → Privacy & data, default 180 days) are removed by `POST /api/admin/settings/retention`. Run it from the UI, or schedule it daily (e.g. Cloud Scheduler) with header `x-cron-secret: <CRON_SECRET>`.

### Notifications
A notification is deleted from Firestore 24 hours after it is read (for admin notifications: after the first admin reads it). Marking it unread again cancels that. Unread notifications are never deleted.
- Reading sets `expireAt`; opening the notification list deletes the caller's expired ones right away and hides them.
- `POST /api/cron/notifications` (header `x-cron-secret: <CRON_SECRET>`, run hourly) deletes the rest across all organizations.
- Optionally let Firestore do it with TTL policies (deletion usually happens within 24 h of `expireAt`):
  `gcloud firestore fields ttls update expireAt --collection-group=notifications --enable-ttl` and the same for `notification_tombstones`.
- Deleting leaves a tiny tombstone (id only, kept 90 days) in `notification_tombstones` so reminders with a fixed id (task assigned, leave decided, absences) are not raised again.

### Network (IP address) lock
A Super Admin can limit any account (except their own) to approved networks: **Employees → Add / Edit → Allowed IP addresses**. Each entry is an IPv4 address (`49.36.12.7`), an IPv4 range (`49.36.12.0/24`), an IPv6 address, or an IPv6 network (`2401:4900:8f5c:54d4::/64`; IPv6 devices rotate their own address, so allow the /64). Local addresses from `ipconfig` (192.168.x.x, fe80::) never reach the server and are refused. Leave the list empty for no restriction.
- Every API call is checked (`requireUser`), not only sign-in. A blocked person sees the IP they're on.
- Each block is audit-logged (`auth.ip_blocked`) and raises a security alert for admins. The form offers the person's last used IP and your own current IP.
- The address checked is the network's **public** IP (office broadband / Wi-Fi), not the device's LAN address, which browsers can't reveal. Home and mobile-data IPs change often, so use the office's static IP.
- **Set this up for your host before relying on it.** The client IP must come from a header your proxy sets: `CLIENT_IP_HEADER` (e.g. `x-vercel-forwarded-for`, `cf-connecting-ip`, `x-real-ip`) or, by default, the right-most `X-Forwarded-For` entry (`TRUSTED_PROXY_HOPS`, default 1). Entries further left can be forged by the client and are ignored.

## Environment
See `.env.example`: Firebase web config, `FIREBASE_PROJECT_ID` / `FIREBASE_CLIENT_EMAIL` / `FIREBASE_PRIVATE_KEY` (server only — never expose), `ORG_TIMEZONE`, `NEXT_PUBLIC_RECAPTCHA_SITE_KEY`, `APP_CHECK_ENFORCE`, `CRON_SECRET`.

## Checks
```bash
npm run typecheck   # tsc --noEmit
npx eslint src
npm test            # node --test (attendance / leave / performance / RBAC rules)
NEXT_DIST_DIR=.next-build npm run build   # production build next to a running dev server
npm run test:rules  # Firestore rules (emulator)
npm run test:e2e    # multi-tenant end-to-end (emulators + Next.js)
```
The emulator suites need Java and firebase-tools.

## First Super Admin
New companies register themselves at `/signup` (the registering person becomes Super Admin). For an organization that existed before signup, claims can't be set from the Firebase Console; bootstrap its first account with:

```bash
node scripts/set-claims.mjs <email> super_admin <organizationId>
```

The user signs out and in again. Everyone else is added from Employee Management → "Add employee" (generated employee ID, invite email or initial password). Accounts created elsewhere appear after "Sync accounts".

## Multi-tenant organizations

Every company is an **organization** with an immutable, random ID (`org_` + 20 chars). One Firebase project serves all of them; isolation is enforced on the server for every request.

### How a company registers
1. `/signup` (public): organization name, owner's full name, official email, mobile, password (8+ chars with upper, lower, digit, symbol), terms acceptance; optional website, industry, address, size.
2. `POST /api/organizations/signup` (rate-limited 5/hour per IP) validates the form and:
   - reserves the **normalized** name in `organization_registry/{sha256}` inside a transaction (case, punctuation and "Pvt Ltd / Private Limited / LLP…" ignored) — duplicate names and duplicate emails get `409`;
   - creates the Firebase Auth user and sets claims `{ organizationId, role: "super_admin", employeeId: "EMP0001", verifyEmail: true }`;
   - writes in one batch `organizations/{id}`, `company_settings/{id}`, `companies/{id}` (billing, `billingEnforced: true`), the owner's `employees/{uid}` membership and four default departments;
   - rolls back the Auth user and name reservation if anything fails.
3. The browser signs in and sends Firebase's verification email. Until the owner verifies, every API except `/api/admin/me` answers `403 EMAIL_NOT_VERIFIED` and the app shows a "verify your email" screen.
4. After verification the owner lands on **Getting Started** (`/admin/onboarding`) → choose a plan (trial or paid, Razorpay) → office/GPS settings → departments → invite the team → teams.

Only the person who registers an organization becomes its Super Admin. Nobody else ever gets `super_admin` without an existing Super Admin's explicit, confirmed action (invitation with `confirmSuperAdmin: true`, or Employee Management).

### How HR, Tech, Managers and Employees are added
- **Users & Invitations** (`/admin/invitations`, permission `employees.create`): email, name, role, department, designation. Roles you can invite are the ones you can assign (Super Admin: any; Admin: HR and below; HR: Manager, Tech, Employee).
- The invitation lives in `organizations/{id}/invitations/{inviteId}` with only a **hash** of its secret, expires after 7 days, and can be renewed (new link) or withdrawn.
- With `RESEND_API_KEY` + `EMAIL_FROM` the link is emailed; otherwise it's shown once to the admin to share.
- `/invite?token=…` → the person sets name and password. The server finds the invitation from the token, checks the hash, locks it in a transaction (single use), reserves an employee seat, creates the account with the **invited** role and organization, and records the membership in `employees/{uid}`. Request parameters can't change the organization or role.
- Employee Management → "Add employee" still works as before.

### Roles
| Role | Panel | Default access |
|---|---|---|
| `super_admin` | admin console | everything in their own organization, incl. billing and renaming the organization |
| `admin` | admin console | everything except `billing.manage` (editable) |
| `hr` | admin console | employees, attendance, leave, tasks, reports (editable) |
| `manager`, `tech` | staff panel | own data + **My Team** for teams they lead (attendance today, open tasks, assign tasks to their members) |
| `employee` | staff panel | own data only |

Teams (`/admin/teams`, `organizations/{id}/teams`) have leads (Manager/Tech) and members. A lead only ever sees members of teams they lead.

### How each organization's data stays isolated
1. Every API verifies the Firebase ID token (revocation checked) — `requireUser` / `verifyFirebaseToken`.
2. `organizationId`, role and employee ID come from **custom claims**, which only server code sets. Nothing the browser sends (body, query, headers) is used to pick the tenant; a request naming another organization is refused (`requireOrganizationAccess`).
3. The organization's status is checked (a platform admin can suspend it); then the role/permission (`requireAdminPerm`, `requireRole`) and, for paid features, the subscription (`requireActiveSubscription`).
4. Every query filters by the caller's `organizationId`, and every record fetched by ID is checked to belong to it (`verifyOrganizationOwnership`) — otherwise `404`.
5. Firestore rules deny all direct client access, so the API is the only way in.

Helpers: `src/lib/auth/guards.ts`. Tenant logic: `src/lib/organization/` (`core.ts` pure rules, `server.ts` Firestore, `status.ts` suspension).

### Data model decision
Existing CRM collections stay **top-level with an `organizationId` field** (`employees`, `attendance`, `employee_tasks`, `leave_requests`, `location_verifications`, `audit_logs`, …). They were already organization-scoped and every query already filters by it, so moving them under `organizations/{id}/…` would be a risky data migration with no security gain. New tenant data uses subcollections:

| Path | Contents |
|---|---|
| `organizations/{organizationId}` | organizationId, organizationName, normalizedOrganizationName, ownerId, email, mobileNumber, industry, companySize, website, address, status, createdAt, updatedAt |
| `organizations/{id}/invitations/{inviteId}` | email, name, role, department, designation, status, secretHash, invitedBy, expiresAt, acceptedAt, acceptedUid |
| `organizations/{id}/teams/{teamId}` | name, description, department, leadUids[], memberUids[] |
| `organization_registry/{sha256(name)}` | organizationId, normalizedName, status, ownerId (duplicate-name guard) |
| `employees/{uid}` | the membership record: uid, organizationId, name, email, phone, role, department, designation, active, invitedBy, createdAt |
| `company_settings/{id}`, `companies/{id}` | organization settings and subscription (see *Subscriptions & billing*) |

No new composite indexes are needed (the new queries are equality-only, `array-contains`, or single-field order).

### Migrating existing data
```bash
node scripts/migrate-organizations.mjs          # dry run: lists organizations, audits every tenant collection
node scripts/migrate-organizations.mjs --apply  # backs up to scripts/backups/, creates missing organizations/{id} + registry entries, validates
```
It never reassigns or deletes data. Documents without an `organizationId` (or with an unknown one) are **listed for a manual decision** — they are not silently given to any organization. Run it on staging first.

### Platform admin
**Master Admin panel: `/master`.** Shows every company: owner, plan bought, subscription status, employee count vs limit, total paid. It also has platform totals (companies, buyers, employees, revenue, MRR), each company's full list of people, payments, plans, webhook events and the audit log. A Master Admin needn't belong to any company. Create or update the login with `MASTER_ADMIN_PASSWORD='…' node scripts/create-master-admin.mjs <email>`; platform admins land on `/master` after signing in.

`node scripts/set-claims.mjs <email> --platform-admin on` → `/admin/platform` lists every organization's subscription; the company detail can **suspend / reactivate** an organization (`PATCH /api/platform/organizations/{id}`; members are refused until reactivated, nothing is deleted). Company Super Admins never get platform access.

### API (new)
| Method & path | Who | Purpose |
|---|---|---|
| `POST /api/organizations/signup` | public | register organization + owner |
| `GET/PATCH /api/admin/organization` | admin (`settings.manage`; rename: super_admin) | organization profile |
| `GET/POST /api/admin/invitations` | `employees.create` | list / invite |
| `POST/DELETE /api/admin/invitations/{id}` | `employees.create` | new link / withdraw |
| `GET/POST /api/invitations` | public (token) | preview / accept |
| `GET/POST /api/admin/teams`, `PATCH/DELETE /api/admin/teams/{id}` | `departments.manage` | teams |
| `GET/POST /api/employee/team` | manager, tech leads | team view / assign task to own team |
| `PATCH /api/platform/organizations/{id}` | platform admin | suspend / reactivate |
| `POST /api/billing/create-subscription`, `POST/DELETE /api/billing/change-plan` | `billing.manage` | aliases of `/subscription` and `/change` |
| `GET /api/billing/payment-history`, `GET /api/billing/invoices[?id=inv_…]` | `billing.view` | payments, invoices (live Razorpay invoice link) |

### Public pages
`/` landing · `/features` · `/pricing` · `/login` · `/signup` · `/forgot-password` · `/invite` · `/terms` · `/privacy`. The Terms and Privacy texts are a **template** — have them reviewed and add your legal entity and grievance-officer details before launch.

### Tests
```bash
npm test            # unit tests (incl. src/lib/organization/core.test.ts)
npm run test:rules  # Firestore rules in the emulator: every collection denies direct client read/write/delete
npm run test:e2e    # Auth + Firestore emulators + a real Next.js server on :3123 — signup, duplicates, email verification,
                    # invitations, role escalation, org A vs org B, employee limit (incl. parallel), team leads,
                    # attendance, GPS verification, webhook signature/duplicates, expiry
```
Both emulator suites need Java and `firebase-tools`; they use a `demo-` project and never touch real data.

## Subscriptions & billing (Razorpay)

**Plans:** a **Free Trial** plan (₹0 for 7 days, up to 5 employees, once per company and owner, no payment details, never charged; started with `POST /api/billing/free-trial`, status `free_trial`) and the paid plans, which are **paid at checkout** — they have no trial period. When the free plan ends, paid features are restricted until a paid plan is bought; data is kept. Older notes below about a trial with a delayed first charge apply only to subscriptions created before this change.
Company-based SaaS billing: one Razorpay subscription per company (= organization), shared by all its employees.

**Plans** (defaults, editable by a platform admin; stored in `subscription_plans`): Starter ₹499/mo · 5 employees, Growth ₹999/mo · 15, Business ₹1,999/mo · 40. Yearly = 10 × monthly. Razorpay plans are created lazily (one per plan, cycle and price, guarded by a Firestore lock) and never duplicated; a price change creates a new Razorpay plan for new subscribers while existing ones keep the price they authorized.

**Pages:** `/pricing` (public) · `/admin/billing` Subscription & Billing (status, usage, dates, payments, cancel, resume, recovery) · `/admin/billing/plans` (subscribe with Checkout, upgrade/downgrade) · `/admin/platform` Platform Admin (all companies, MRR/ARR, distribution, payments, plan editor, failed webhooks, audit).

**Who can do what:** `billing.view` / `billing.manage` permissions. Super Admin has both; Admin has view only by default (a Super Admin can grant manage on Roles & Permissions). The platform console needs the custom claim `platformAdmin: true`:
```bash
node scripts/set-claims.mjs <email> --platform-admin on    # sign out and in again
```

**Flow:** `POST /api/billing/subscription` (server picks plan/price, creates the Razorpay subscription, returns only key_id + subscription_id) → Razorpay Checkout (customer authorizes the mandate) → `POST /api/billing/verify` (HMAC of `payment_id|subscription_id` with the key secret, then the state is read from Razorpay's API) → webhooks keep it current. Creating a subscription never grants access by itself; only Razorpay-confirmed states do.

**Trial** (optional, 7 days): the mandate is authorized at checkout with `start_at` = trial end, so the first charge happens at trial end and is disclosed before checkout. One trial per company and per owner (hashed email in `trial_registry`).

**Access rules** (`src/lib/billing/core.ts`, enforced in `requireAdminPerm` and in `requireUser` for staff): active → full; trial → until trial end; pending → `BILLING_PENDING_GRACE_DAYS` grace; halted/expired/completed → restricted; cancelled → until paid-through date; paused → `BILLING_PAUSED_ACCESS`. Restricted APIs answer `402 SUBSCRIPTION_INACTIVE`. Billing, notifications, settings, roles, employee management and profile stay reachable. **`BILLING_ENFORCEMENT=off` (default) keeps every company working during rollout**; set `on` once companies have subscribed.

**Employee limit:** checked on the server when creating an employee, reactivating one or moving an account off Super Admin. A seat is reserved in a Firestore transaction on `companies/{org}` (counted with active accounts), so parallel requests can't exceed the limit. Super Admin accounts don't use a seat. Nothing is ever deleted on downgrade, cancellation or expiry; over-limit companies just can't add more.

**Plan changes:** Razorpay Update Subscription (`schedule_change_at` now or cycle_end). Downgrading below the active employee count is blocked for "now" and needs an explicit acknowledgement for "cycle end". Any amount Razorpay charges for an immediate change is decided by Razorpay and shown on its invoice; the app adds no proration of its own. The company's plan and limit change only when Razorpay reports the new plan.

### Firestore (new collections, all server-only; rules deny clients)
| Collection | Key | Contents |
|---|---|---|
| `companies` | organizationId | companyId, companyName, ownerId, planId, subscriptionStatus, employeeLimit, billingCycle, planAmount (paise), razorpayCustomerId, razorpaySubscriptionId, pendingSubscriptionId, currentPeriodStart/End, nextChargeAt, startAt, trialEndsAt, trialUsed, pendingSince, cancelAtCycleEnd, pendingChange, pendingSeats, createdAt, updatedAt |
| `subscription_plans` | starter / growth / business | name, monthlyPrice, yearlyPrice (₹), employeeLimit, features, isActive, monthly/yearlyRazorpayPlanId (+Amount), razorpayPlanIds (history) |
| `company_subscriptions` | Razorpay subscription id | companyId, planId, status, razorpayStatus, billingCycle, startAt, currentPeriodStart/End, cancelAtCycleEnd, isTrial, trialEndsAt, createdAt, updatedAt |
| `payment_history` | Razorpay payment id | companyId, razorpayPaymentId, razorpaySubscriptionId, amount (paise), currency, status, method, paymentDate, invoiceId, createdAt (immutable except status reconciliation) |
| `billing_events` | Razorpay event id | eventId, eventType, processingStatus (processing/processed/ignored/failed), attempts, receivedAt, processedAt, error (no payload or secrets) |
| `subscription_audit_logs` | auto | companyId, action, previousPlan, newPlan, performedBy, details, timestamp |
| `trial_registry` | sha256(owner email) | companyId, subscriptionId, at |

Deploy rules + indexes again: `firebase deploy --only firestore:rules,firestore:indexes` (4 new composite indexes).

### Setup
1. **Env** (server only, see `.env.example`): `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, optional `BILLING_ENFORCEMENT`, `BILLING_PENDING_GRACE_DAYS`, `BILLING_PAUSED_ACCESS`, `BILLING_TRIAL_ENABLED`, `BILLING_TRIAL_DAYS`. Never prefix them with `NEXT_PUBLIC_`.
2. **Razorpay Dashboard** (start in **Test Mode**): Account & Settings → API Keys → generate keys → put them in env. Subscriptions must be enabled on the account (Payments → Subscriptions); for UPI AutoPay / e-mandate ask Razorpay to enable recurring methods. Plans are created by the app on first checkout, or link existing ones in Platform Admin → Plans (the amount and period are checked).
3. **Webhook**: Account & Settings → Webhooks → Add: URL `https://<your-domain>/api/webhooks/razorpay`, a strong secret (same value as `RAZORPAY_WEBHOOK_SECRET`), events: `subscription.authenticated`, `subscription.activated`, `subscription.charged`, `subscription.pending`, `subscription.halted`, `subscription.cancelled`, `subscription.paused`, `subscription.resumed`, `subscription.completed`, `subscription.updated`, `payment.failed`. Local testing needs a public tunnel (e.g. ngrok); without webhooks, "Refresh status" on Billing reads the state from Razorpay.
4. **Daily job**: `POST /api/billing/cron` with header `x-cron-secret: <CRON_SECRET>` (reconciles subscriptions past their dates, sends trial-ending / renewal / expiry notifications).
5. Make yourself platform admin (above), open `/admin/platform`, check the plans, then subscribe from `/admin/billing/plans` with Razorpay test cards / UPI `success@razorpay`.
6. When ready, set `BILLING_ENFORCEMENT=on`.

### Test checklist (Razorpay Test Mode)
Automated (`npm test`): checkout and webhook signature verification (valid / invalid / tampered body), webhook duplicate handling, status mapping, access rules for every state (incl. trial expiry, grace, paid-through), employee-limit and reservation logic, downgrade rules, plan lookup for old prices, billing permissions.
Manual: subscribe with and without trial → `trialing`/`active`; successful renewal (Dashboard → subscription → simulate charge) → payment row + notification; failed charge (test card that fails) → `pending` then `halted`, recovery via new subscription; resend a webhook → logged as duplicate; send one with a wrong signature → 400; cancel now / at cycle end; upgrade now; downgrade with too many employees (blocked now, acknowledged at cycle end); add employees up to the limit (incl. two at once); a company admin calling `/api/platform/*` → 403; company B can't read company A's billing (all billing routes use the caller's own organization); `BILLING_ENFORCEMENT=on` with an expired subscription → paid APIs 402, Billing still works.

## Deployment
1. Create the Firebase project, enable Email/Password sign-in, create a service account and fill `.env.local` (or the host's secret store).
2. `firebase deploy --only firestore:rules,firestore:indexes`
3. Run `node scripts/migrate-organizations.mjs` (dry run, then `--apply`) if the project has data from before signup; set `APP_URL`, and optionally `RESEND_API_KEY` / `EMAIL_FROM` for invitation emails. Bootstrap a platform admin with `set-claims.mjs --platform-admin on`.
4. Deploy the Next.js app (`npm run build && npm start`, or Vercel / Cloud Run / Firebase App Hosting) with the same env vars.
5. Optional: enable App Check, schedule the retention job, put a WAF/edge rate limit in front when running several instances.
6. Review Indian privacy/employment obligations with counsel and publish the transparency notice (System Settings → Privacy & data).
