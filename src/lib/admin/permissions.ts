// Role-based access control. Pure (no Firebase) so it can be unit-tested with `node --test`.
// Effective permissions = role defaults, overridden per organization in company_settings/{org}.rolePermissions.

export const ROLES = ["super_admin", "admin", "hr", "manager", "tech", "employee"] as const;
export type Role = (typeof ROLES)[number];

/** Roles that use the admin area. Managers and employees use the employee self-service panel. */
export const ADMIN_AREA_ROLES: Role[] = ["super_admin", "admin", "hr"];
export const isAdminAreaRole = (role: string) => (ADMIN_AREA_ROLES as string[]).includes(role);

const RANK: Record<Role, number> = { super_admin: 4, admin: 3, hr: 2, manager: 1, tech: 1, employee: 0 };
/** Staff-panel roles that can lead a team (see their team members, assign tasks to them). */
export const TEAM_LEAD_ROLES: Role[] = ["manager", "tech"];
export const roleRank = (role: string) => RANK[role as Role] ?? 0;

export const PERMISSIONS = {
  "employees.view": "View employees",
  "employees.create": "Create employees",
  "employees.edit": "Edit employees",
  "employees.deactivate": "Deactivate / delete employees",
  "monitoring.view": "View live monitoring & activity",
  "attendance.view": "View attendance",
  "attendance.approve": "Approve attendance corrections & edit attendance",
  "breaks.view": "View breaks",
  "tasks.view": "View tasks",
  "tasks.assign": "Create, assign & edit tasks",
  "leave.view": "View leave",
  "leave.approve": "Approve / reject leave & manage balances",
  "performance.view": "View performance analytics",
  "reports.view": "View reports",
  "reports.export": "Export reports",
  "departments.manage": "Manage departments, designations & hierarchy",
  "settings.manage": "Manage company settings & policies",
  "notifications.view": "Receive admin notifications",
  "roles.manage": "Manage role permissions",
  "audit.view": "View audit logs",
  "billing.view": "View subscription & billing",
  "billing.manage": "Manage subscription (subscribe, change plan, cancel)"
} as const;
export type Permission = keyof typeof PERMISSIONS;
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];

export const PERMISSION_GROUPS: [string, Permission[]][] = [
  ["Employees", ["employees.view", "employees.create", "employees.edit", "employees.deactivate"]],
  ["Monitoring & attendance", ["monitoring.view", "attendance.view", "attendance.approve", "breaks.view"]],
  ["Workforce", ["tasks.view", "tasks.assign", "leave.view", "leave.approve", "performance.view"]],
  ["Reports", ["reports.view", "reports.export"]],
  ["System", ["departments.manage", "settings.manage", "notifications.view", "roles.manage", "audit.view"]],
  ["Billing", ["billing.view", "billing.manage"]]
];

export const DEFAULT_ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  super_admin: ALL_PERMISSIONS,
  // Paying for and cancelling the subscription is the company owner's (Super Admin's) call by default.
  admin: ALL_PERMISSIONS.filter(p => p !== "billing.manage"),
  hr: ["employees.view", "employees.create", "employees.edit", "monitoring.view", "attendance.view", "attendance.approve", "breaks.view",
    "tasks.view", "tasks.assign", "leave.view", "leave.approve", "performance.view", "reports.view", "reports.export", "notifications.view"],
  manager: [],
  tech: [],
  employee: []
};

/** Roles whose permission set can be edited at all (super_admin is always everything; staff roles have no admin access). */
export const EDITABLE_ROLES: Role[] = ["admin", "hr"];

/**
 * A role's effective permissions. super_admin always has everything; other admin-area roles use the
 * organization override when one is stored, else the defaults. Unknown permission names are dropped.
 */
export function resolvePermissions(role: string, overrides?: Partial<Record<string, unknown>>): Permission[] {
  if (role === "super_admin") return ALL_PERMISSIONS;
  if (!isAdminAreaRole(role)) return [];
  const o = overrides?.[role];
  if (Array.isArray(o)) return ALL_PERMISSIONS.filter(p => o.includes(p));
  return DEFAULT_ROLE_PERMISSIONS[role as Role] ?? [];
}

/**
 * Whether `actor` may edit the permission set of `target`. Only strictly lower roles, so nobody can
 * widen their own role's access; an admin also needs roles.manage. super_admin can edit admin and hr.
 */
export function canEditRolePermissions(actorRole: string, actorPerms: Permission[], targetRole: string) {
  if (!(EDITABLE_ROLES as string[]).includes(targetRole)) return false;
  if (actorRole !== "super_admin" && !actorPerms.includes("roles.manage")) return false;
  return roleRank(actorRole) > roleRank(targetRole);
}

/** An editor may only grant permissions they hold themselves (no privilege escalation through the matrix). */
export function grantablePermissions(actorRole: string, actorPerms: Permission[]) {
  return actorRole === "super_admin" ? ALL_PERMISSIONS : actorPerms;
}

/** Roles `actor` may give to someone. super_admin: any; admin: hr and below; hr: manager and employee. */
export function assignableRoles(actorRole: string): Role[] {
  if (actorRole === "super_admin") return [...ROLES];
  if (actorRole === "admin") return ["hr", "manager", "tech", "employee"];
  if (actorRole === "hr") return ["manager", "tech", "employee"];
  return [];
}

/**
 * Whether `actor` may edit, deactivate or delete an account that currently has `targetRole`. Only strictly lower
 * roles (super_admin manages everyone): an admin can’t reset another admin’s password or email and act as them.
 */
export function canManageAccount(actorRole: string, targetRole: string) {
  if (actorRole === "super_admin") return true;
  return roleRank(actorRole) > roleRank(targetRole);
}

export const ROLE_LABELS: Record<string, string> = { super_admin: "Super admin", admin: "Admin", hr: "HR", manager: "Manager", tech: "Tech", employee: "Employee" };
