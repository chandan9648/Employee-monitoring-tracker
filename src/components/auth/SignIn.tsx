 "use client";
import { FormEvent, useState } from "react";
import { signInWithEmailAndPassword } from "firebase/auth";
import { auth, firebaseConfigured } from "@/lib/firebase/client";

export function SignIn() {
  const [email, setEmail] = useState(""); const [password, setPassword] = useState("");
  const [error, setError] = useState(""); const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError("");
    try { await signInWithEmailAndPassword(auth, email, password); location.reload(); }
    catch { setError("Sign-in failed. Check your credentials and Firebase configuration."); }
    finally { setBusy(false); }
  }
  if (!firebaseConfigured) return <div className="panel p-5 text-sm text-amber-200">Configure Firebase client values in .env.local, then restart the dev server.</div>;
  return <form onSubmit={submit} className="panel mx-auto grid w-full max-w-md gap-3 p-6">
    <h2 className="text-xl font-semibold">Employee sign in</h2>
    <input className="rounded-lg border border-slate-700 bg-slate-950 p-3" type="email" placeholder="Work email" value={email} onChange={e=>setEmail(e.target.value)} required />
    <input className="rounded-lg border border-slate-700 bg-slate-950 p-3" type="password" placeholder="Password" value={password} onChange={e=>setPassword(e.target.value)} required />
    {error && <p className="text-sm text-rose-300">{error}</p>}
    <button disabled={busy} className="rounded-lg bg-blue-600 p-3 font-medium disabled:opacity-50">{busy ? "Signing in..." : "Sign in"}</button>
  </form>;
}
