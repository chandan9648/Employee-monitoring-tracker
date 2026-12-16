"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/ui/Icon";
import { Avatar, Card, Empty, ErrorBox, Loading, PageHeader, StatCard, StatusBadge } from "@/components/ui/ui";
import { TeamChart } from "@/components/charts/Charts";
import { EmployeeFormModal, useEmployees } from "@/components/admin/EmployeeForms";
import { useAuth } from "@/components/auth/AuthGate";
import { useNow } from "@/components/monitoring/SessionChip";
import { fmtClock, fmtDur, fmtT } from "@/lib/format";
import { isAdminRole } from "@/lib/monitoring/useAuthClaims";

const ORDER: Record<string, number> = { active: 0, idle: 1, on_break: 2, disconnected: 3, offline: 4, disabled: 5 };

export default function AdminOverview() {
  const { claims } = useAuth();
  const router = useRouter();
  const now = useNow();
  const { employees, loading, error, reload } = useEmployees();
  const [adding, setAdding] = useState(false);

  // Admin and HR accounts run the monitoring; they are never counted as staff.
  const staff = useMemo(() => employees.filter(e => !isAdminRole(e.role) && !e.disabled), [employees]);
  const c = useMemo(() => {
    const by = (s: string) => staff.filter(e => e.live.status === s).length;
    const present = staff.filter(e => e.today.activeSeconds + e.today.idleSeconds > 0);
    return {
      active: by("active"), idle: by("idle"), onBreak: by("on_break"), offline: staff.length - by("active") - by("idle") - by("on_break"),
      present: present.length, activeTotal: staff.reduce((a, e) => a + e.today.activeSeconds, 0)
    };
  }, [staff]);
  const live = useMemo(() => [...staff].sort((a, b) => (ORDER[a.live.status] ?? 9) - (ORDER[b.live.status] ?? 9) || b.today.activeSeconds - a.today.activeSeconds), [staff]);
  const notIn = staff.filter(e => e.today.activeSeconds + e.today.idleSeconds === 0);

  if (loading) return <Loading />;
  return <>
    <PageHeader title="Overview" subtitle={`Live team status · ${new Date(now).toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" })}`}
      actions={<><button onClick={() => void reload()} className="btn btn-outline"><Icon name="refresh" size={18} />Refresh</button>
        <button onClick={() => setAdding(true)} className="btn btn-primary"><Icon name="person_add" size={18} />Add employee</button></>} />
    {error && <ErrorBox message={error} />}

    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <StatCard icon="group" tone="blue" label="Employees" value={staff.length} sub={`${c.present} signed in today`} />
      <StatCard icon="bolt" tone="green" label="Active now" value={c.active} sub={staff.length ? `${Math.round((c.active / staff.length) * 100)}% of team` : "—"} />
      <StatCard icon="coffee" tone="violet" label="Idle / on break" value={`${c.idle} / ${c.onBreak}`} sub="Idle = no input for 1 min" />
      <StatCard icon="schedule" tone="amber" label="Team active today" value={fmtDur(c.activeTotal)} sub={c.present ? `Avg ${fmtDur(c.activeTotal / c.present)} per person` : "No activity yet"} />
    </div>

    {!staff.length ? <Card><Empty icon="group_add" title="Add your first employee">Create an account for each employee. Once they sign in, their live status appears here.
      <div className="mt-4"><button onClick={() => setAdding(true)} className="btn btn-primary"><Icon name="person_add" size={18} />Add employee</button></div></Empty></Card>
    : <div className="grid gap-6 xl:grid-cols-5">
      <Card title="Live team" icon="sensors" className="xl:col-span-3" bodyClass="p-0"
        actions={<span className="text-xs text-subtle">Auto-refreshes every 15s</span>}>
        <ul className="divide-y divide-line">{live.map(e => {
          const since = e.live.status === "on_break" ? e.live.breakStartedAt : e.live.loginAt;
          return <li key={e.uid}>
            <button onClick={() => router.push(`/admin/employees/${e.uid}`)} className="flex w-full items-center gap-3 px-5 py-3 text-left transition hover:bg-surface-2">
              <Avatar name={e.name || e.email} />
              <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{e.name || e.email}</span><span className="block truncate text-xs text-subtle">{[e.designation, e.department].filter(Boolean).join(" · ") || e.email}</span></span>
              <span className="hidden text-right text-xs text-muted sm:block">
                <span className="block">Active {fmtDur(e.today.activeSeconds)}</span>
                <span className="block text-subtle">{["active", "idle", "on_break"].includes(e.live.status) && since ? `${e.live.status === "on_break" ? "Break" : "Online"} ${fmtClock((now - since) / 1000)}` : e.live.lastSeenAt ? `Last seen ${fmtT(e.live.lastSeenAt)}` : "Not signed in today"}</span>
              </span>
              <StatusBadge status={e.live.status} />
              <Icon name="chevron_right" size={18} className="text-subtle" />
            </button>
          </li>;
        })}</ul>
      </Card>

      <div className="space-y-6 xl:col-span-2">
        <Card title="Active time today" icon="leaderboard">
          {c.activeTotal ? <TeamChart rows={staff.map(e => ({ name: e.name || e.email, activeSeconds: e.today.activeSeconds }))} />
            : <Empty icon="bar_chart" title="No activity yet today" />}
        </Card>
        <Card title="Not signed in today" icon="person_off" actions={<Link href="/admin/attendance" className="text-xs font-medium text-brand-fg hover:underline">Attendance →</Link>}>
          {notIn.length ? <ul className="space-y-2">{notIn.slice(0, 8).map(e => <li key={e.uid} className="flex items-center gap-2 text-sm"><Avatar name={e.name || e.email} size={26} /><span className="truncate">{e.name || e.email}</span><span className="ml-auto text-xs text-subtle">{e.department}</span></li>)}
            {notIn.length > 8 && <li className="text-xs text-subtle">+{notIn.length - 8} more</li>}</ul>
            : <p className="flex items-center gap-2 text-sm text-emerald-600 dark:text-emerald-400"><Icon name="check_circle" size={18} />Everyone has signed in today.</p>}
        </Card>
      </div>
    </div>}

    {adding && <EmployeeFormModal actorRole={claims.role} onClose={() => setAdding(false)} onSaved={() => void reload()} />}
  </>;
}
