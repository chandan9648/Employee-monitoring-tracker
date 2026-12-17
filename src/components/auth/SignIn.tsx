"use client";
import { FormEvent, useState } from "react";
import { sendPasswordResetEmail, signInWithEmailAndPassword } from "firebase/auth";
import Image from "next/image";
import Link from "next/link";
import { auth, firebaseConfigured } from "@/lib/firebase/client";
import { Icon } from "@/components/ui/Icon";
import { Alert, ThemeToggle } from "@/components/ui/ui";

const FEATURES: [string, string, string][] = [
  ["schedule", "Automatic attendance", "Sign-in, sign-out, active and idle time recorded for you."],
  ["coffee", "Breaks that count", "Start and end breaks in one click; break time is tracked separately."],
  ["insights", "Clear reports", "Daily and weekly activity for employees and admins."],
  ["shield_lock", "Privacy first", "Only counts — never keystrokes, screenshots or other websites."]
];

export function SignIn() {
  const [email, setEmail] = useState(""); const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState(""); const [info, setInfo] = useState(""); const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError(""); setInfo("");
    // On success the auth listener on this page redirects to the right dashboard.
    try { await signInWithEmailAndPassword(auth, email.trim(), password); }
    catch (err) {
      const code = (err as { code?: string }).code || "";
      setError(code.includes("too-many-requests") ? "Too many attempts. Wait a few minutes and try again."
        : code.includes("user-disabled") ? "This account has been disabled. Contact your admin."
        : "Incorrect email or password.");
      setBusy(false);
    }
  }
  async function forgot() {
    setError(""); setInfo("");
    if (!email.trim()) { setError("Enter your email first, then click “Forgot password”."); return; }
    try { await sendPasswordResetEmail(auth, email.trim()); setInfo("If that email has an account, a reset link is on its way."); }
    catch { setInfo("If that email has an account, a reset link is on its way."); }
  }

  return <div className="grid min-h-screen lg:grid-cols-2">
    <section className="relative hidden flex-col justify-between overflow-hidden bg-gradient-to-br from-blue-600 to-indigo-700 p-12 text-white lg:flex">
      <div><span className="inline-flex rounded-2xl bg-white px-4 py-3 shadow-lg"><Image src="/logo.png" alt="Work Pulse Analyzer" width={190} height={143} priority /></span></div>
      <div className="max-w-md">
        <h1 className="text-4xl font-semibold leading-tight tracking-tight">Know how work is going — without watching over anyone’s shoulder.</h1>
        <ul className="mt-10 space-y-5">{FEATURES.map(([icon, t, d]) => <li key={t} className="flex gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-white/15"><Icon name={icon} size={20} /></span>
          <span><span className="block font-medium">{t}</span><span className="block text-sm text-blue-100">{d}</span></span>
        </li>)}</ul>
      </div>
      <p className="text-xs text-blue-200">Monitoring runs only while you are signed in to this app.</p>
    </section>

    <section className="relative flex items-center justify-center p-6">
      <div className="absolute right-4 top-4"><ThemeToggle /></div>
      <div className="w-full max-w-sm">
        <div className="mb-8 lg:hidden"><span className="inline-flex rounded-2xl bg-white px-3 py-2 shadow-sm ring-1 ring-line"><Image src="/logo.png" alt="Work Pulse Analyzer" width={150} height={113} priority /></span></div>
        <h2 className="text-2xl font-semibold tracking-tight">Welcome back</h2>
        <p className="mt-1 text-sm text-muted">Sign in with your work email.</p>
        {!firebaseConfigured ? <div className="mt-6"><Alert>Configure the Firebase client values in .env.local, then restart the dev server.</Alert></div> :
          <form onSubmit={submit} className="mt-8 space-y-4">
            <div><label className="label" htmlFor="email">Work email</label>
              <div className="relative"><Icon name="mail" size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-subtle" />
                <input id="email" className="input !pl-10" type="email" autoComplete="email" placeholder="you@company.com" value={email} onChange={e => setEmail(e.target.value)} required /></div></div>
            <div><div className="flex items-center justify-between"><label className="label" htmlFor="password">Password</label><button type="button" onClick={() => void forgot()} className="mb-1.5 text-xs font-medium text-brand-fg hover:underline">Forgot password?</button></div>
              <div className="relative"><Icon name="lock" size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-subtle" />
                <input id="password" className="input !px-10" type={show ? "text" : "password"} autoComplete="current-password" placeholder="Enter your password" value={password} onChange={e => setPassword(e.target.value)} required />
                <button type="button" onClick={() => setShow(s => !s)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-subtle hover:text-fg" aria-label={show ? "Hide password" : "Show password"}><Icon name={show ? "visibility_off" : "visibility"} size={18} /></button></div></div>
            {error && <Alert tone="rose">{error}</Alert>}
            {info && <Alert tone="blue">{info}</Alert>}
            <button disabled={busy} className="btn btn-primary w-full !py-2.5">{busy ? <><Icon name="progress_activity" size={18} className="animate-spin" />Signing in…</> : <>Sign in<Icon name="arrow_forward" size={18} /></>}</button>
          </form>}
        <p className="mt-4 text-center text-sm"><Link href="/forgot-password" className="text-brand-fg hover:underline">Reset your password</Link></p>
        <p className="mt-8 text-center text-sm text-muted">New company? <Link href="/signup" className="font-medium text-accent-fg hover:underline">Register your organization</Link></p>
        <p className="mt-2 text-center text-xs text-subtle">Team members join through the invitation from their admin. <Link href="/" className="hover:underline">Home</Link></p>
      </div>
    </section>
  </div>;
}
