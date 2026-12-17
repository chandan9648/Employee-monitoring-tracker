// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ALL_PERMISSIONS, DEFAULT_ROLE_PERMISSIONS, assignableRoles, canEditRolePermissions, canManageAccount,
  grantablePermissions, isAdminAreaRole, resolvePermissions
} from "./permissions.ts";

test("resolvePermissions: super_admin is fixed, overrides apply to other admin roles, staff get none", () => {
  assert.deepEqual(resolvePermissions("super_admin", { super_admin: [] }), ALL_PERMISSIONS);
  assert.deepEqual(resolvePermissions("hr"), DEFAULT_ROLE_PERMISSIONS.hr);
  assert.deepEqual(resolvePermissions("hr", { hr: ["leave.view", "bogus.perm"] }), ["leave.view"]);
  assert.deepEqual(resolvePermissions("employee", { employee: ALL_PERMISSIONS }), []);
  assert.deepEqual(resolvePermissions("manager"), []);
  assert.equal(isAdminAreaRole("manager"), false);
  assert.equal(isAdminAreaRole("super_admin"), true);
});

test("nobody can widen their own role or a higher one", () => {
  const admin = resolvePermissions("admin");
  assert.equal(canEditRolePermissions("admin", admin, "admin"), false, "own role");
  assert.equal(canEditRolePermissions("admin", admin, "hr"), true);
  assert.equal(canEditRolePermissions("admin", admin.filter(p => p !== "roles.manage"), "hr"), false, "needs roles.manage");
  assert.equal(canEditRolePermissions("hr", ALL_PERMISSIONS, "hr"), false);
  assert.equal(canEditRolePermissions("super_admin", [], "admin"), true);
  assert.equal(canEditRolePermissions("super_admin", [], "super_admin"), false);
  assert.deepEqual(grantablePermissions("admin", ["leave.view"]), ["leave.view"]);
});

test("account management follows rank", () => {
  assert.deepEqual(assignableRoles("hr"), ["manager", "tech", "employee"]);
  assert.ok(!assignableRoles("admin").includes("super_admin"));
  assert.equal(canManageAccount("hr", "admin"), false);
  assert.equal(canManageAccount("hr", "hr"), false);
  assert.equal(canManageAccount("hr", "employee"), true);
  assert.equal(canManageAccount("admin", "super_admin"), false);
  assert.equal(canManageAccount("admin", "admin"), false);
  assert.equal(canManageAccount("admin", "hr"), true);
  assert.ok(!assignableRoles("admin").includes("admin"));
  assert.equal(canManageAccount("super_admin", "admin"), true);
});
