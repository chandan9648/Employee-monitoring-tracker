"use client";
import { AuthGate } from "@/components/auth/AuthGate";
import { AppShell, STAFF_NAV } from "@/components/layout/AppShell";
import { ActivityTracker } from "@/components/monitoring/ActivityTracker";
import { SessionChip } from "@/components/monitoring/SessionChip";
import { LocationGate } from "@/components/monitoring/LocationGate";
import { Toaster } from "@/components/ui/feedback";
import { EmployeeProvider, NotificationBell, useEmployee } from "@/components/employee/EmployeeContext";

// Employee self-service panel. The tracker lives in the layout so it keeps one session across page changes.
export default function EmployeeLayout({ children }: { children: React.ReactNode }) {
  return <AuthGate area="staff">
    <EmployeeProvider>
      <ActivityTracker />
      <LocationGate />
      <Shell>{children}</Shell>
      <Toaster />
    </EmployeeProvider>
  </AuthGate>;
}

function Shell({ children }: { children: React.ReactNode }) {
  const { unread, photo } = useEmployee();
  return <AppShell nav={STAFF_NAV} variant="employee" photo={photo} badges={{ "/me/notifications": unread }}
    topbarExtra={<><SessionChip /><NotificationBell /></>}>{children}</AppShell>;
}
