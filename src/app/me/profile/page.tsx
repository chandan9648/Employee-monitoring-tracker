"use client";
import { FormEvent, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { signOut } from "firebase/auth";
import { auth } from "@/lib/firebase/client";
import { Icon } from "@/components/ui/Icon";
import { Alert, Avatar, Card, ErrorBox, Field, PageHeader, Pill } from "@/components/ui/ui";
import { PageSkeleton, confirmDialog, toast } from "@/components/ui/feedback";
import { ChangePassword } from "@/components/profile/ProfilePage";
import { useEmployee } from "@/components/employee/EmployeeContext";
import { endSession } from "@/lib/monitoring/tracker-store";
import { api, useApi } from "@/lib/useApi";
import { fmtDT } from "@/lib/format";
import type { Profile, Shift } from "@/types/employee";

type ProfileResp = { profile: Profile; shift: Shift };
type Device = { id: string; current: boolean; status: string; device: { browser?: string; os?: string; deviceType?: string } | null; loginAt: number | null; lastSeenAt: number | null };

/** Crops the picture to a centred square and re-encodes it as a small JPEG (fits the 80 KB API limit). */
async function toAvatar(file: File, size = 160): Promise<string> {
  const bmp = await createImageBitmap(file);
  const side = Math.min(bmp.width, bmp.height);
  const c = document.createElement("canvas"); c.width = c.height = size;
  c.getContext("2d")!.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, size, size);
  bmp.close();
  for (const q of [0.85, 0.7, 0.5]) { const url = c.toDataURL("image/jpeg", q); if (url.length < 78_000) return url; }
  throw new Error("Image is too large");
}

const deviceIcon = (t?: string) => (t === "mobile" ? "smartphone" : t === "tablet" ? "tablet" : "computer");

export default function MyProfilePage() {
  const r = useApi<ProfileResp>("/api/employee/profile");
  if (!r.data) return r.error ? <ErrorBox {...r.error} /> : <PageSkeleton cards={0} />;
  const { profile: p, shift } = r.data;
  return <div className="space-y-6">
    <PageHeader title="My profile" subtitle="Your details as recorded by HR. You can update your phone number and photo." />
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-6 lg:col-span-2">
        <Details p={p} shift={shift} onSaved={patch => r.setData(d => d && ({ ...d, profile: { ...d.profile, ...patch } }))} />
        <Devices />
      </div>
      <div className="space-y-6">
        <ChangePassword email={p.email} />
        <Alert tone="blue">Your role, organization and permissions are managed by your administrator and can’t be changed here. Contact HR from <a href="/me/support" className="underline">Help &amp; Support</a> if something is wrong.</Alert>
      </div>
    </div>
  </div>;
}

function Details({ p, shift, onSaved }: { p: Profile; shift: Shift; onSaved: (patch: Partial<Profile>) => void }) {
  const { setPhoto } = useEmployee();
  const [phone, setPhone] = useState(p.phone || "");
  const [busy, setBusy] = useState<"" | "phone" | "photo">("");
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => setPhone(p.phone || ""), [p.phone]);

  async function savePhone(e: FormEvent) {
    e.preventDefault(); setBusy("phone");
    try { await api.patch("/api/employee/profile", { phone: phone.trim() }); onSaved({ phone: phone.trim() }); toast.success("Phone number saved"); }
    catch (err) { toast.error("Couldn’t save", err instanceof Error ? err.message : undefined); }
    finally { setBusy(""); }
  }
  async function setPicture(file: File | null) {
    setBusy("photo");
    try {
      const photo = file ? await toAvatar(file) : "";
      await api.patch("/api/employee/profile", { photo });
      onSaved({ photo: photo || null }); setPhoto(photo || null);
      toast.success(file ? "Photo updated" : "Photo removed");
    } catch (err) { toast.error("Couldn’t update the photo", err instanceof Error ? err.message : undefined); }
    finally { setBusy(""); if (fileRef.current) fileRef.current.value = ""; }
  }

  return <Card title="Personal details" icon="badge">
    <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
      <Avatar name={p.name || p.email} size={88} src={p.photo} />
      <div className="min-w-0 flex-1">
        <p className="text-lg font-semibold">{p.name || "—"}</p>
        <p className="text-sm text-muted">{[p.designation, p.department].filter(Boolean).join(" · ") || "—"}</p>
        <div className="mt-2 flex flex-wrap gap-2"><Pill tone="slate">{p.employeeId}</Pill><Pill tone={p.role === "manager" ? "amber" : "blue"}>{p.role}</Pill></div>
      </div>
      <div className="flex gap-2">
        <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) void setPicture(f); }} />
        <button onClick={() => fileRef.current?.click()} disabled={!!busy} className="btn btn-outline btn-sm"><Icon name="photo_camera" size={18} />{busy === "photo" ? "Uploading…" : p.photo ? "Change photo" : "Upload photo"}</button>
        {p.photo && <button onClick={() => void setPicture(null)} disabled={!!busy} className="btn btn-ghost btn-sm" aria-label="Remove photo"><Icon name="delete" size={18} /></button>}
      </div>
    </div>
    <div className="mt-6 grid gap-4 sm:grid-cols-2">
      <Field label="Full name" value={p.name || "—"} />
      <Field label="Employee ID" value={p.employeeId} />
      <Field label="Email" value={p.email} />
      <Field label="Department" value={p.department || "—"} />
      <Field label="Designation" value={p.designation || "—"} />
      <Field label="Joining date" value={p.joiningDate ? new Date(`${p.joiningDate}T00:00:00`).toLocaleDateString([], { dateStyle: "medium" }) : "—"} />
      <Field label="Reporting manager" value={p.reportingManager || "—"} />
      <Field label="Shift" value={`${shift.start} – ${shift.end}`} />
    </div>
    <form onSubmit={savePhone} className="mt-6 flex flex-col gap-2 border-t border-line pt-5 sm:flex-row sm:items-end">
      <div className="flex-1"><label className="label" htmlFor="phone">Phone number</label>
        <input id="phone" className="input" type="tel" inputMode="tel" maxLength={20} pattern="[+0-9 ()\-]{0,20}" value={phone} onChange={e => setPhone(e.target.value)} placeholder="+91 98xxxxxxxx" /></div>
      <button disabled={busy === "phone" || phone.trim() === (p.phone || "")} className="btn btn-primary"><Icon name="save" size={18} />{busy === "phone" ? "Saving…" : "Save"}</button>
    </form>
  </Card>;
}

function Devices() {
  const router = useRouter();
  const r = useApi<{ devices: Device[] }>("/api/employee/sessions?preset=today");
  const [busy, setBusy] = useState(false);
  async function logoutAll() {
    const ok = await confirmDialog({ title: "Log out from all devices?", body: "Every open session (including this one) will be ended and you’ll need to sign in again everywhere.", confirmLabel: "Log out everywhere", tone: "danger" });
    if (!ok) return;
    setBusy(true);
    try {
      await api.del("/api/employee/sessions");
      await endSession().catch(() => {});
      await signOut(auth);
      router.replace("/login");
    } catch (e) { toast.error("Couldn’t log out everywhere", e instanceof Error ? e.message : undefined); setBusy(false); }
  }
  return <Card title="Active devices" icon="devices" actions={<button onClick={() => void logoutAll()} disabled={busy} className="btn btn-outline btn-sm text-rose-600"><Icon name="logout" size={18} />{busy ? "Logging out…" : "Log out from all devices"}</button>}>
    {r.error ? <ErrorBox {...r.error} /> : !r.data ? <p className="text-sm text-muted">Loading…</p>
      : !r.data.devices.length ? <p className="text-sm text-muted">No open sessions.</p>
        : <ul className="divide-y divide-line">{r.data.devices.map(d => <li key={d.id} className="flex items-center gap-3 py-3">
          <span className="grid h-9 w-9 place-items-center rounded-full bg-surface-2 text-muted"><Icon name={deviceIcon(d.device?.deviceType)} size={20} /></span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">{[d.device?.browser, d.device?.os].filter(Boolean).join(" on ") || "Unknown device"}{d.current && <span className="ml-2"><Pill tone="green">This device</Pill></span>}</p>
            <p className="text-xs text-muted">Signed in {fmtDT(d.loginAt)} · last seen {fmtDT(d.lastSeenAt)}</p>
          </div>
        </li>)}</ul>}
  </Card>;
}
