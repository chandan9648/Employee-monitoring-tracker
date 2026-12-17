"use client";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import Link from "next/link";
import { Icon } from "@/components/ui/Icon";
import { ApiError, monitoringFetch } from "@/lib/monitoring/client";

type Ctx = { unread: number; refreshUnread: () => void; photo: string | null; setPhoto: (p: string | null) => void; subscriptionBlocked: string | null };
const EmployeeCtx = createContext<Ctx>({ unread: 0, refreshUnread: () => {}, photo: null, setPhoto: () => {}, subscriptionBlocked: null });
export const useEmployee = () => useContext(EmployeeCtx);

/** Shared state for the employee panel chrome: unread notification count (polled) and the profile photo. */
export function EmployeeProvider({ children }: { children: React.ReactNode }) {
  const [unread, setUnread] = useState(0);
  const [photo, setPhoto] = useState<string | null>(null);
  // The company's subscription doesn't allow access (the server answers 402 SUBSCRIPTION_INACTIVE on staff APIs).
  const [subscriptionBlocked, setBlocked] = useState<string | null>(null);
  const refreshUnread = useCallback(() => {
    monitoringFetch("/api/employee/notifications?count=1", undefined, "GET").then(r => { setUnread(r.unread); setBlocked(null); })
      .catch(e => { if (e instanceof ApiError && e.code === "SUBSCRIPTION_INACTIVE") setBlocked(e.message); });
  }, []);
  useEffect(() => {
    refreshUnread();
    monitoringFetch("/api/employee/profile", undefined, "GET").then(r => setPhoto(r.profile.photo))
      .catch(e => { if (e instanceof ApiError && e.code === "SUBSCRIPTION_INACTIVE") setBlocked(e.message); });
    const t = setInterval(() => { if (document.visibilityState === "visible") refreshUnread(); }, 60_000);
    return () => clearInterval(t);
  }, [refreshUnread]);
  return <EmployeeCtx.Provider value={{ unread, refreshUnread, photo, setPhoto, subscriptionBlocked }}>{children}</EmployeeCtx.Provider>;
}

export function NotificationBell() {
  const { unread } = useEmployee();
  return <Link href="/me/notifications" className="btn btn-ghost relative !p-2" aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}>
    <Icon name="notifications" size={22} filled={unread > 0} />
    {unread > 0 && <span className="absolute right-1 top-1 grid min-w-4 place-items-center rounded-full bg-accent px-1 text-[10px] font-semibold leading-4 text-white">{unread > 9 ? "9+" : unread}</span>}
  </Link>;
}
