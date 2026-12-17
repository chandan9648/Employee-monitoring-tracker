"use client";
import { FormEvent, useState } from "react";
import Link from "next/link";
import { sendPasswordResetEmail } from "firebase/auth";
import { auth } from "@/lib/firebase/client";
import { PublicShell } from "@/components/public/PublicShell";
import { Alert } from "@/components/ui/ui";

// Firebase Authentication sends the reset link. The reply never says whether the email has an account.
export default function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError("");
    try { await sendPasswordResetEmail(auth, email.trim()); setDone(true); }
    catch (err) {
      const code = (err as { code?: string }).code || "";
      if (code.includes("invalid-email")) setError("Enter a valid email address.");
      else if (code.includes("too-many-requests")) setError("Too many attempts. Wait a few minutes and try again.");
      else setDone(true);
    } finally { setBusy(false); }
  }
  return <PublicShell>
    <div className="mx-auto max-w-sm px-4 py-16">
      <h1 className="text-2xl font-semibold tracking-tight">Reset your password</h1>
      <p className="mt-1 text-sm text-muted">Enter your work email and we’ll send you a link to choose a new password.</p>
      {done ? <div className="mt-6"><Alert tone="green">If that email has an account, a reset link is on its way. Check your inbox and spam folder.</Alert>
        <Link href="/login" className="btn btn-primary mt-6 w-full">Back to sign in</Link></div> :
        <form onSubmit={submit} className="mt-6 space-y-4">
          <div><label className="label" htmlFor="fp-email">Work email</label><input id="fp-email" className="input" type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} required /></div>
          {error && <Alert tone="rose">{error}</Alert>}
          <button className="btn btn-primary w-full" disabled={busy}>{busy ? "Sending…" : "Send reset link"}</button>
          <p className="text-center text-sm"><Link href="/login" className="text-brand-fg hover:underline">Back to sign in</Link></p>
        </form>}
    </div>
  </PublicShell>;
}
