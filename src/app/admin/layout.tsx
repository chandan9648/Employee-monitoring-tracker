"use client";
import { AuthGate } from "@/components/auth/AuthGate";
import { ADMIN_NAV, AppShell } from "@/components/layout/AppShell";

// Admin and HR area. Admin/HR accounts are not monitored, so no ActivityTracker here.
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <AuthGate area="admin"><AppShell nav={ADMIN_NAV}>{children}</AppShell></AuthGate>;
}
