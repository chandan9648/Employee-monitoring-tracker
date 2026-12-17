"use client";
import { AuthGate, useAuth } from "@/components/auth/AuthGate";
import { AppShell, STAFF_NAV } from "@/components/layout/AppShell";
import { ActivityTracker } from "@/components/monitoring/ActivityTracker";
import { SessionChip } from "@/components/monitoring/SessionChip";
import { LocationGate } from "@/components/monitoring/LocationGate";
import { Toaster } from "@/components/ui/feedback";
import { Icon } from "@/components/ui/Icon";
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
  const { unread, photo, subscriptionBlocked } = useEmployee();
  const { claims } = useAuth();
  const nav = STAFF_NAV.filter(n => !n.roles || n.roles.includes(claims.role));
  return <AppShell nav={nav} variant="employee" photo={photo} badges={{ "/me/notifications": unread }}
    topbarExtra={<><SessionChip /><NotificationBell /></>}>
    {subscriptionBlocked ? <div className="card mx-auto mt-6 max-w-lg p-6 text-center">
      <span className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-300"><Icon name="lock" size={26} /></span>
      <p className="font-medium">Your company’s subscription is inactive</p>
      <p className="mt-1 text-sm text-muted">Work tracking and the employee panel are paused until your company’s admin renews the subscription. Nothing you did is lost.</p>
      <p className="mt-3 text-xs text-subtle">{subscriptionBlocked}</p>
    </div> : children}
  </AppShell>;
}
