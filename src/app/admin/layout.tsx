"use client";
import { Suspense } from "react";
import { AuthGate } from "@/components/auth/AuthGate";
import { AdminShell } from "@/components/admin/AdminShell";
import { PageSkeleton } from "@/components/ui/feedback";

// Admin console for super_admin / admin / hr. Admin accounts are not monitored, so no ActivityTracker here.
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <AuthGate area="admin"><AdminShell><Suspense fallback={<PageSkeleton />}>{children}</Suspense></AdminShell></AuthGate>;
}
