"use client";
import { FormEvent, useEffect, useState } from "react";
import { EmailAuthProvider, reauthenticateWithCredential, updatePassword } from "firebase/auth";
import { Icon } from "@/components/ui/Icon";
import { Alert, Avatar, Card, ErrorBox, Field, Loading, PageHeader, Pill, roleTone } from "@/components/ui/ui";
import { useAuth } from "@/components/auth/AuthGate";
import { monitoringFetch } from "@/lib/monitoring/client";
import { fmtDT } from "@/lib/format";
import type { Member } from "@/types/api";

/** The signed-in user's own profile plus a change-password form (for both employees and admins). */
export function ProfilePage() {
  const { user } = useAuth();
  const [me, setMe] = useState<Member | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    monitoringFetch("/api/me/summary?preset=today", undefined, "GET").then(r => setMe(r.employee)).catch(e => setError(e instanceof Error ? e.message : "Unable to load profile."));
  }, []);

  return <>
    <PageHeader title="My profile" subtitle="Your account details. Ask an admin to change your name, department or role." />
    {error && <ErrorBox message={error} />}
    {!me && !error ? <Loading /> : me && <div className="grid gap-6 lg:grid-cols-3">
      <Card className="lg:col-span-2">
        <div className="flex flex-wrap items-center gap-4">
          <Avatar name={me.name || me.email} size={64} />
          <div><h2 className="text-xl font-semibold">{me.name || "—"}</h2><p className="text-sm text-muted">{me.email}</p>
            <div className="mt-2 flex gap-2"><Pill tone={roleTone(me.role)}>{me.role}</Pill>{me.department && <Pill>{me.department}</Pill>}</div></div>
        </div>
        <dl className="mt-6 grid gap-5 border-t border-line pt-6 sm:grid-cols-2">
          <Field label="Designation" value={me.designation || "—"} />
          <Field label="Department" value={me.department || "—"} />
          <Field label="Phone" value={me.phone || "—"} />
          <Field label="Employee ID" value={<span className="font-mono text-xs">{me.employeeId}</span>} />
          <Field label="Account created" value={fmtDT(me.createdAt)} />
          <Field label="Last sign-in" value={fmtDT(me.lastSignInAt)} />
        </dl>
      </Card>
      <ChangePassword email={user.email || ""} />
    </div>}
  </>;
}

export function ChangePassword({ email }: { email: string }) {
  const { user } = useAuth();
  const [cur, setCur] = useState(""); const [next, setNext] = useState(""); const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<{ tone: "rose" | "green"; text: string } | null>(null);
  async function submit(e: FormEvent) {
    e.preventDefault(); setMsg(null);
    if (next.length < 8) return setMsg({ tone: "rose", text: "New password must be at least 8 characters." });
    if (next !== confirm) return setMsg({ tone: "rose", text: "The new passwords don’t match." });
    setBusy(true);
    try {
      await reauthenticateWithCredential(user, EmailAuthProvider.credential(email, cur));
      await updatePassword(user, next);
      setCur(""); setNext(""); setConfirm(""); setMsg({ tone: "green", text: "Password changed." });
    } catch (err) {
      const code = (err as { code?: string }).code || "";
      setMsg({ tone: "rose", text: code.includes("wrong-password") || code.includes("invalid-credential") ? "Current password is incorrect." : code.includes("too-many") ? "Too many attempts. Try again later." : "Couldn’t change the password." });
    } finally { setBusy(false); }
  }
  return <Card title="Change password" icon="key">
    <form onSubmit={submit} className="space-y-3">
      <div><label className="label" htmlFor="cur">Current password</label><input id="cur" className="input" type="password" autoComplete="current-password" value={cur} onChange={e => setCur(e.target.value)} required /></div>
      <div><label className="label" htmlFor="new">New password</label><input id="new" className="input" type="password" autoComplete="new-password" minLength={8} value={next} onChange={e => setNext(e.target.value)} required /></div>
      <div><label className="label" htmlFor="confirm">Confirm new password</label><input id="confirm" className="input" type="password" autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)} required /></div>
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      <button disabled={busy} className="btn btn-primary w-full"><Icon name="lock_reset" size={18} />{busy ? "Saving…" : "Update password"}</button>
    </form>
  </Card>;
}
