"use client";
import { useEffect } from "react";
import Link from "next/link";
import { Icon } from "@/components/ui/Icon";
import { Avatar, Card, Empty, ErrorBox, StatCard, StatusBadge } from "@/components/ui/ui";
import { FadeIn, PageSkeleton } from "@/components/ui/feedback";
import { StackedBars } from "@/components/employee/EmployeeCharts";
import { BreakControl } from "@/components/employee/BreakControl";
import { useEmployee } from "@/components/employee/EmployeeContext";
import { useNow } from "@/components/monitoring/SessionChip";
import { useTracker } from "@/lib/monitoring/tracker-store";
import { useApi } from "@/lib/useApi";
import { fmtClock, fmtDur, fmtT } from "@/lib/format";
import type { Dashboard } from "@/types/employee";
import { notifIcon } from "@/components/employee/meta";

const greeting = (h: number) => (h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening");
const PRIORITY_TONE: Record<string, string> = { urgent: "text-rose-600 dark:text-rose-400", high: "text-accent-fg", medium: "text-blue-600 dark:text-blue-300", low: "text-subtle" };

export default function EmployeeDashboard() {
  const tracker = useTracker();
  const now = useNow();
  const { refreshUnread } = useEmployee();
  const d = useApi<Dashboard>("/api/employee/dashboard", { refreshMs: 30_000, deps: [tracker.version] });
  const hours = useApi<{ hours: { hour: number; active: number; idle: number }[] }>("/api/employee/activity?timeline=0", { refreshMs: 60_000 });
  useEffect(() => { if (d.data) refreshUnread(); }, [d.data, refreshUnread]);

  if (!d.data) return d.error ? <ErrorBox {...d.error} /> : <PageSkeleton cards={8} />;
  const { profile: p, today, attendance, tasks, leave, notifications, shift } = d.data;
  const live = tracker.status === "starting" || tracker.status === "stopped" || tracker.status === "location" ? "offline" : tracker.status === "error" ? "disconnected" : tracker.status;
  const leaveLeft = leave.reduce((a, l) => a + l.available, 0);
  const worked = today.workedSeconds;
  const h = (hours.data?.hours || []).filter(x => x.hour >= 7 && x.hour <= 21);

  return <FadeIn><div className="space-y-6">
    {/* Welcome */}
    <section className="card relative overflow-hidden p-6">
      <div className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-accent-soft blur-2xl" />
      <div className="relative flex flex-wrap items-center gap-5">
        <Avatar name={p.name || p.email} src={p.photo} size={64} />
        <div className="min-w-0 flex-1">
          <p className="text-sm text-muted">{new Date(now).toLocaleDateString([], { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</p>
          <h1 className="text-2xl font-semibold tracking-tight">{greeting(new Date(now).getHours())}, {(p.name || p.email).split(" ")[0]}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
            <span className="inline-flex items-center gap-1"><Icon name="badge" size={16} />ID <span className="font-mono text-xs">{p.employeeId.slice(0, 10)}</span></span>
            {p.department && <span className="inline-flex items-center gap-1"><Icon name="apartment" size={16} />{p.department}</span>}
            {p.designation && <span className="inline-flex items-center gap-1"><Icon name="work" size={16} />{p.designation}</span>}
            <span className="inline-flex items-center gap-1"><Icon name="schedule" size={16} />Shift {shift.start}–{shift.end}</span>
          </p>
        </div>
        <div className="text-right">
          <StatusBadge status={live} />
          <p className="mt-2 font-mono text-3xl font-semibold tabular-nums">{tracker.loginAt ? fmtClock((now - tracker.loginAt) / 1000) : "0:00:00"}</p>
          <p className="text-xs text-subtle">Current session · logged in {fmtT(today.checkInAt)}{today.lateMinutes ? <span className="ml-1 text-accent-fg">({today.lateMinutes} min late)</span> : null}</p>
        </div>
      </div>
    </section>

    <div className="grid gap-6 xl:grid-cols-3">
      <div className="space-y-6 xl:col-span-2">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard icon="work_history" tone="blue" label="Working hours today" value={fmtDur(worked)} sub={`Active + idle, breaks excluded`} />
          <StatCard icon="bolt" tone="green" label="Active time" value={fmtDur(today.activeSeconds)} sub={today.focusRatio != null ? `${today.focusRatio}% of working time` : "—"} />
          <StatCard icon="hourglass_empty" tone="amber" label="Idle time" value={fmtDur(today.idleSeconds)} sub="No input for 1+ minute" />
          <StatCard icon="coffee" tone="violet" label="Break time" value={fmtDur(today.breakSeconds)} />
          <StatCard icon="event_available" tone="green" label="Attendance" value={attendance.percent != null ? `${attendance.percent}%` : "—"} sub={`${attendance.present} present · ${attendance.halfDay} half · ${attendance.absent} absent this month`} />
          <StatCard icon="pending_actions" tone="amber" label="Pending tasks" value={tasks.pending + tasks.inProgress} sub={`${tasks.inProgress} in progress`} />
          <StatCard icon="task_alt" tone="blue" label="Completed tasks" value={tasks.completed} />
          <StatCard icon="beach_access" tone="violet" label="Leave balance" value={`${leaveLeft} days`} sub={leave.map(l => `${l.type[0].toUpperCase()}${l.type.slice(1)} ${l.available}`).join(" · ")} />
        </div>

        <Card title="Today, hour by hour" icon="bar_chart" actions={<Link href="/me/activity" className="text-xs font-medium text-accent-fg hover:underline">Full activity →</Link>}>
          {h.some(x => x.active + x.idle > 0)
            ? <StackedBars ariaLabel="Active and idle minutes per hour today" labels={h.map(x => `${String(x.hour).padStart(2, "0")}:00`)} format={v => `${Math.round(v)}m`} height={240}
                series={[{ label: "Active", slot: 1, data: h.map(x => Math.round(x.active / 6) / 10) }, { label: "Idle", slot: 2, data: h.map(x => Math.round(x.idle / 6) / 10) }]} />
            : <Empty icon="monitoring" title="No activity yet today">Your hourly activity appears here as you work.</Empty>}
        </Card>

        <Card title="My tasks" icon="task_alt" bodyClass="p-0" actions={<Link href="/me/tasks" className="text-xs font-medium text-accent-fg hover:underline">All tasks →</Link>}>
          {tasks.upcoming.length ? <ul className="divide-y divide-line">{tasks.upcoming.map(t => <li key={t.id}>
            <Link href="/me/tasks" className="flex items-center gap-3 px-5 py-3 hover:bg-surface-2">
              <Icon name="flag" size={18} filled className={PRIORITY_TONE[t.priority]} />
              <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{t.title}</span><span className="block text-xs text-subtle">{t.dueDate ? `Due ${t.dueDate}` : "No deadline"} · {t.progress}%</span></span>
              <StatusBadge status={t.status} />
            </Link></li>)}</ul>
            : <Empty icon="task_alt" title="No open tasks">Tasks assigned to you will appear here.</Empty>}
        </Card>
      </div>

      <div className="space-y-6">
        <Card title="Break" icon="coffee"><BreakControl onChange={() => void d.reload()} /></Card>

        <Card title="Notifications" icon="notifications" bodyClass="p-0"
          actions={<Link href="/me/notifications" className="text-xs font-medium text-accent-fg hover:underline">{notifications.unread ? `${notifications.unread} unread →` : "View all →"}</Link>}>
          {notifications.recent.length ? <ul className="divide-y divide-line">{notifications.recent.map(n => <li key={n.id}>
            <Link href={n.link || "/me/notifications"} className="flex gap-3 px-5 py-3 hover:bg-surface-2">
              <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-fg"><Icon name={notifIcon(n.type)} size={18} /></span>
              <span className="min-w-0"><span className="block text-sm font-medium">{n.title}</span><span className="line-clamp-2 block text-xs text-muted">{n.body}</span><span className="block text-[11px] text-subtle">{n.createdAt ? new Date(n.createdAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : ""}</span></span>
            </Link></li>)}</ul>
            : <Empty icon="notifications_off" title="You’re all caught up" />}
        </Card>

        <Card title="Leave balance" icon="beach_access" actions={<Link href="/me/leave" className="text-xs font-medium text-accent-fg hover:underline">Apply →</Link>}>
          <ul className="space-y-3">{leave.map(l => <li key={l.type}>
            <div className="mb-1 flex justify-between text-sm"><span className="font-medium capitalize">{l.type}</span><span className="text-muted">{l.available} of {l.total} left{l.pending ? ` · ${l.pending} pending` : ""}</span></div>
            <div className="h-2 overflow-hidden rounded-full bg-surface-2"><div className="h-full rounded-full bg-accent" style={{ width: `${l.total ? (l.available / l.total) * 100 : 0}%` }} /></div>
          </li>)}</ul>
        </Card>
      </div>
    </div>
  </div></FadeIn>;
}
