"use client";
import { useState } from "react";
import Link from "next/link";
import { Icon } from "@/components/ui/Icon";
import { Alert, Card, Empty, StatCard, StatusBadge } from "@/components/ui/ui";
import { ActivityChart } from "@/components/charts/Charts";
import { useAuth } from "@/components/auth/AuthGate";
import { useReport } from "@/components/reports/ActivityReport";
import { useNow } from "@/components/monitoring/SessionChip";
import { endBreak, startBreak, useTracker } from "@/lib/monitoring/tracker-store";
import { fmtClock, fmtDur, fmtT, pct } from "@/lib/format";

function greeting(h: number) { return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening"; }

export default function MyDashboard() {
  const { user } = useAuth();
  const tracker = useTracker();
  const now = useNow();
  const today = useReport("/api/me/summary");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const onBreak = tracker.status === "on_break";

  async function toggleBreak() {
    setBusy(true); setErr("");
    try { if (onBreak) await endBreak(); else await startBreak(); void today.reload(); }
    catch (e) { setErr(e instanceof Error ? e.message : "Could not update break."); }
    finally { setBusy(false); }
  }

  const t = today.data?.totals;
  const tracked = t ? t.activeSeconds + t.idleSeconds : 0;
  const first = (user.displayName || "").split(" ")[0];

  return <>
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <p className="text-sm text-muted">{new Date(now).toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" })}</p>
        <h1 className="text-2xl font-semibold tracking-tight">{greeting(new Date(now).getHours())}{first ? `, ${first}` : ""} 👋</h1>
      </div>
      <Link href="/me/history" className="btn btn-outline"><Icon name="insights" size={18} />View my activity</Link>
    </div>

    {/* Session */}
    <section className={`card overflow-hidden ${onBreak ? "ring-2 ring-violet-500/40" : ""}`}>
      <div className="grid gap-6 p-6 md:grid-cols-[1fr_auto] md:items-center">
        <div className="flex items-center gap-5">
          <span className={`grid h-16 w-16 shrink-0 place-items-center rounded-2xl ${onBreak ? "bg-violet-500/10 text-violet-600 dark:text-violet-300" : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-300"}`}>
            <Icon name={onBreak ? "coffee" : "work"} size={32} />
          </span>
          <div>
            <div className="flex items-center gap-2"><p className="text-sm text-muted">{onBreak ? "You’re on a break" : "Current session"}</p>{tracker.status !== "starting" && tracker.status !== "stopped" && <StatusBadge status={tracker.status === "error" ? "disconnected" : tracker.status} />}</div>
            <p className="mt-1 font-mono text-4xl font-semibold tabular-nums tracking-tight">
              {onBreak && tracker.breakStartedAt ? fmtClock((now - tracker.breakStartedAt) / 1000) : tracker.loginAt ? fmtClock((now - tracker.loginAt) / 1000) : "0:00:00"}
            </p>
            <p className="mt-1 text-xs text-subtle">{onBreak ? "Break time — activity isn’t counted until you resume." : tracker.loginAt ? `Signed in at ${fmtT(tracker.loginAt)}` : "Starting session…"}</p>
          </div>
        </div>
        <div className="flex flex-col gap-2 md:items-end">
          <button disabled={busy || !tracker.sessionId} onClick={() => void toggleBreak()} className={`btn !px-5 !py-2.5 ${onBreak ? "btn-success" : "btn-outline"}`}>
            <Icon name={onBreak ? "play_arrow" : "coffee"} size={20} />{onBreak ? "End break & resume" : "Start break"}
          </button>
          <p className="text-xs text-subtle">Sign out from the menu at top right when you finish work.</p>
        </div>
      </div>
      {(err || tracker.status === "error") && <div className="border-t border-line p-4"><Alert tone="rose">{err || tracker.error || "Monitoring couldn’t connect. Check your connection and refresh."}</Alert></div>}
    </section>

    {/* Today */}
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <StatCard icon="bolt" tone="blue" label="Active today" value={t ? fmtDur(t.activeSeconds) : "—"} sub={tracked ? `${pct(t!.activeSeconds, tracked)}% of tracked time` : "Keep working — it updates live"} />
      <StatCard icon="hourglass_empty" tone="amber" label="Idle today" value={t ? fmtDur(t.idleSeconds) : "—"} sub="No input for over a minute" />
      <StatCard icon="coffee" tone="violet" label="Breaks today" value={t ? fmtDur(t.breakSeconds) : "—"} sub={t ? `${t.breaks} break${t.breaks === 1 ? "" : "s"}` : ""} />
      <StatCard icon="login" tone="green" label="Started work at" value={fmtT(today.data?.firstActivityAt)} sub={`Last activity ${fmtT(today.data?.lastActivityAt)}`} />
    </div>

    <div className="grid gap-6 xl:grid-cols-3">
      <Card title="Today, hour by hour" icon="bar_chart" className="xl:col-span-2">
        {today.data && tracked ? <ActivityChart series={today.data.series} hourly height={260} />
          : <Empty icon="monitoring" title="No activity yet today">Your hourly activity will appear here as you work.</Empty>}
      </Card>
      <Card title="What’s recorded" icon="shield_lock">
        <ul className="space-y-3 text-sm">
          {([["check_circle", "Sign-in, sign-out and break times", true], ["check_circle", "Active vs idle time (idle = no input for 1 minute)", true], ["check_circle", "Number of clicks, key presses and scrolls", true],
            ["cancel", "What you type or click on", false], ["cancel", "Screenshots, camera or microphone", false], ["cancel", "Other apps, tabs or websites", false]] as [string, string, boolean][])
            .map(([icon, text, yes]) => <li key={text} className="flex gap-2"><Icon name={icon} size={18} className={yes ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"} /><span className={yes ? "" : "text-muted"}>{text}</span></li>)}
        </ul>
        <p className="mt-4 text-xs text-subtle">Recording happens only while this app is open and you’re signed in.</p>
      </Card>
    </div>
  </>;
}
