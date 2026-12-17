"use client";
import { FormEvent, Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { signInWithEmailAndPassword } from "firebase/auth";
import { auth } from "@/lib/firebase/client";
import { PublicShell } from "@/components/public/PublicShell";
import { Alert, Loading } from "@/components/ui/ui";
import { PasswordInput } from "@/components/ui/PasswordInput";

type Preview = { state: "pending" | "accepted" | "revoked" | "expired"; email: string; name: string; role: string; roleLabel: string; organizationName: string; expiresAt: number | null };

/** Invitation acceptance: the token in the link decides the organization and role; the person only sets name and password. */
function Accept() {
  const token = useSearchParams().get("token") || "";
  const router = useRouter();
  const [p, setP] = useState<Preview | null>(null);
  const [loadError, setLoadError] = useState("");
  const [name, setName] = useState(""); const [password, setPassword] = useState(""); const [confirm, setConfirm] = useState("");
  const [error, setError] = useState(""); const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!token) { setLoadError("This invitation link is incomplete. Open the link from your email again."); return; }
    fetch(`/api/invitations?token=${encodeURIComponent(token)}`).then(async r => { const b = await r.json(); if (!r.ok) throw new Error(b.error || "Invalid invitation"); setP(b); setName(b.name || ""); })
      .catch(e => setLoadError(e.message));
  }, [token]);

  async function submit(e: FormEvent) {
    e.preventDefault(); setError("");
    if (password !== confirm) { setError("Passwords do not match."); return; }
    setBusy(true);
    try {
      const r = await fetch("/api/invitations", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, name, password }) });
      const b = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(b.error || "Couldn’t accept the invitation");
      await signInWithEmailAndPassword(auth, p!.email, password);
      router.replace("/login");
    } catch (err) { setError((err as Error).message); setBusy(false); }
  }

  if (loadError) return <div className="space-y-4"><Alert tone="rose">{loadError}</Alert><Link href="/login" className="btn btn-outline">Go to sign in</Link></div>;
  if (!p) return <Loading />;
  if (p.state !== "pending") return <div className="space-y-4">
    <Alert tone={p.state === "accepted" ? "blue" : "amber"}>{p.state === "accepted" ? "This invitation was already accepted. Sign in with your email and password." : p.state === "expired" ? "This invitation has expired. Ask your admin to send a new one." : "This invitation was withdrawn. Contact your admin."}</Alert>
    <Link href="/login" className="btn btn-primary">Sign in</Link></div>;

  return <form onSubmit={submit} className="card space-y-4 p-6">
    <p className="text-sm">You’re invited to join <b>{p.organizationName}</b> as <b>{p.roleLabel}</b>.</p>
    <div><label className="label">Email</label><input className="input" value={p.email} disabled /></div>
    <div><label className="label" htmlFor="iv-name">Full name</label><input id="iv-name" className="input" value={name} onChange={e => setName(e.target.value)} autoComplete="name" required minLength={2} /></div>
    <div><label className="label" htmlFor="iv-pw">Choose a password</label><PasswordInput id="iv-pw" value={password} onChange={e => setPassword(e.target.value)} autoComplete="new-password" required minLength={8} />
      <p className="mt-1 text-xs text-subtle">At least 8 characters with upper- and lowercase letters and a digit.</p></div>
    <div><label className="label" htmlFor="iv-pw2">Confirm password</label><PasswordInput id="iv-pw2" value={confirm} onChange={e => setConfirm(e.target.value)} autoComplete="new-password" required /></div>
    {error && <Alert tone="rose">{error}</Alert>}
    <button className="btn btn-accent w-full" disabled={busy}>{busy ? "Creating your account…" : "Accept invitation"}</button>
    {p.expiresAt && <p className="text-center text-xs text-subtle">Link valid until {new Date(p.expiresAt).toLocaleString()}</p>}
  </form>;
}

export default function InvitePage() {
  return <PublicShell><div className="mx-auto max-w-md px-4 py-12">
    <h1 className="mb-6 text-2xl font-semibold tracking-tight">Accept your invitation</h1>
    <Suspense fallback={<Loading />}><Accept /></Suspense>
  </div></PublicShell>;
}
