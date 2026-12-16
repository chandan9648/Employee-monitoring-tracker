"use client";
import { AuthGate } from "@/components/auth/AuthGate";
import { AppShell, STAFF_NAV } from "@/components/layout/AppShell";
import { ActivityTracker } from "@/components/monitoring/ActivityTracker";
import { SessionChip } from "@/components/monitoring/SessionChip";

// Employee/manager area. The tracker lives in the layout so it keeps one session across page changes.
export default function StaffLayout({ children }: { children: React.ReactNode }) {
  return <AuthGate area="staff">
    <ActivityTracker />
    <AppShell nav={STAFF_NAV} topbarExtra={<SessionChip />}>{children}</AppShell>
  </AuthGate>;
}
