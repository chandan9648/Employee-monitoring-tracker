 "use client";
import { useEffect, useState } from "react";
import { onAuthStateChanged, signOut, User } from "firebase/auth";
import { Activity, BarChart3, Clock3, LogOut, ShieldCheck, Users } from "lucide-react";
import { auth } from "@/lib/firebase/client";
import { SignIn } from "@/components/auth/SignIn";
import { ActivityTracker } from "@/components/monitoring/ActivityTracker";

export function MonitoringShell() {
  const [user, setUser] = useState<User|null>(null);
  const [ready, setReady] = useState(false);
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState("");
  useEffect(() => onAuthStateChanged(auth, async u => {
    setUser(u); setReady(true);
    if (u) {
      try {
        const token = await u.getIdToken();
        const res = await fetch("/api/admin/monitoring/overview", { headers: { Authorization: `Bearer ${token}` } });
        const json = await res.json(); if (res.ok) setData(json); else setError(json.error || "Admin access required");
      } catch { setError("Unable to load dashboard."); }
    }
  }), []);
  if (!ready) return <main className="p-10 text-slate-400">Loading CRM monitoring…</main>;
  if (!user) return <main className="grid min-h-screen place-items-center p-5"><SignIn /></main>;
  return <main className="min-h-screen">
    <ActivityTracker />
    <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 px-6 py-5">
      <div><p className="text-xs uppercase tracking-[.2em] text-blue-300">CRM / Workforce</p><h1 className="text-2xl font-bold">Employee Monitoring</h1></div>
      <div className="flex items-center gap-3"><span className="hidden text-sm text-slate-400 sm:block">{user.email}</span><button onClick={()=>signOut(auth)} className="flex items-center gap-2 rounded-lg border border-slate-700 px-3 py-2 text-sm"><LogOut size={16}/> Sign out</button></div>
    </header>
    <div className="mx-auto max-w-7xl space-y-6 p-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Metric icon={<Users/>} label="Online sessions" value={data?.totalOnline ?? "—"} />
        <Metric icon={<Activity/>} label="Active" value={data?.active ?? "—"} />
        <Metric icon={<Clock3/>} label="Idle" value={data?.idle ?? "—"} />
        <Metric icon={<ShieldCheck/>} label="Monitoring" value="Enabled" />
      </div>
      <section className="panel p-5">
        <div className="mb-4 flex items-center justify-between"><h2 className="font-semibold">Live sessions</h2><span className="text-xs text-slate-500">Refresh the page to reload</span></div>
        {error && <p className="mb-3 text-sm text-amber-300">{error}</p>}
        {data?.sessions?.length ? <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="text-slate-400"><tr><th className="p-3">Employee ID</th><th className="p-3">Session</th><th className="p-3">Status</th><th className="p-3">Last heartbeat</th></tr></thead><tbody>{data.sessions.map((s:any)=><tr key={s.id} className="border-t border-slate-800"><td className="p-3">{s.employeeId}</td><td className="p-3 font-mono text-xs">{s.id.slice(0,12)}…</td><td className="p-3"><span className="rounded-full bg-emerald-500/10 px-2 py-1 text-emerald-300">{s.status}</span></td><td className="p-3 text-slate-400">{s.lastHeartbeatAt?new Date(s.lastHeartbeatAt._seconds*1000).toLocaleString():"—"}</td></tr>)}</tbody></table></div> : <div className="py-10 text-center text-sm text-slate-500">No active sessions available, or your account does not have HR/admin access.</div>}
      </section>
      <section className="grid gap-4 md:grid-cols-2">
        <div className="panel p-5"><BarChart3 className="mb-3 text-blue-300"/><h3 className="font-semibold">Activity analytics</h3><p className="mt-2 text-sm text-slate-400">Activity batches are collected every 10 seconds. Add date-range aggregation and charts as the next implementation step.</p></div>
        <div className="panel p-5"><Clock3 className="mb-3 text-orange-300"/><h3 className="font-semibold">Attendance & sessions</h3><p className="mt-2 text-sm text-slate-400">Session records are server timestamped. Add scheduled reconciliation and daily attendance summaries before payroll use.</p></div>
      </section>
    </div>
  </main>;
}
function Metric({icon,label,value}:{icon:React.ReactNode;label:string;value:string|number}) {
  return <div className="panel p-5"><div className="mb-4 text-blue-300">{icon}</div><p className="text-sm text-slate-400">{label}</p><p className="mt-1 text-3xl font-semibold">{value}</p></div>;
}
