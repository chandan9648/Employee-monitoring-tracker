"use client";
import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { sendPasswordResetEmail } from "firebase/auth";
import { auth } from "@/lib/firebase/client";
import { Icon } from "@/components/ui/Icon";
import { Alert, Avatar, Modal } from "@/components/ui/ui";
import { confirmDialog, toast } from "@/components/ui/feedback";
import { useAdmin } from "@/components/admin/AdminShell";
import { api, useApi } from "@/lib/useApi";
import { ROLE_LABELS } from "@/lib/admin/permissions";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { MAX_IP_RULES, ipv6Network64, ipv6NetworkRule, parseIpRule } from "@/lib/security/ip-core";
import { monitoringFetch } from "@/lib/monitoring/client";

export type AdminEmployee = {
  uid: string; employeeId: string; email: string; name: string; phone: string; department: string; designation: string; role: string; active: boolean;
  photo: string | null; joiningDate: string | null; reportingManagerUid: string | null; reportingManager: string | null; location: string | null; shiftId: string | null;
  leaveQuota: Record<string, number> | null; createdAt: number | null;
  allowedIps?: string[]; lastIp?: string | null;
};
type Dept = { id: string | null; name: string; designations: string[] };
type ShiftOpt = { id: string; name: string; start: string; end: string };

/** Square-crops an image and re-encodes it as a ≤80 KB JPEG data URL (what the API accepts). */
export async function toAvatar(file: File, size = 160): Promise<string> {
  const bmp = await createImageBitmap(file);
  const side = Math.min(bmp.width, bmp.height);
  const c = document.createElement("canvas"); c.width = c.height = size;
  c.getContext("2d")!.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, size, size);
  bmp.close();
  for (const q of [0.85, 0.7, 0.5]) { const url = c.toDataURL("image/jpeg", q); if (url.length < 78_000) return url; }
  throw new Error("Image is too large");
}

/** Sends Firebase's password-reset email after the server authorizes and audit-logs it. */
export async function sendResetEmail(uid: string) {
  const ok = await confirmDialog({ title: "Send password reset email?", body: "The employee gets an email with a link to choose a new password. Their current password keeps working until they do.", confirmLabel: "Send email" });
  if (!ok) return;
  try {
    const { email } = await api.post(`/api/admin/employees/${uid}/reset`, {});
    await sendPasswordResetEmail(auth, email);
    toast.success("Reset email sent", email);
  } catch (e) { toast.error("Couldn’t send the email", e instanceof Error ? e.message : undefined); }
}

const ROLE_LABEL: Record<string, string> = ROLE_LABELS;

/** Create or edit an employee. Only fields the caller may change are sent; the server re-checks everything. */
export function EmployeeForm({ employee, onClose, onSaved }: { employee?: AdminEmployee; onClose: () => void; onSaved: (uid: string) => void }) {
  const { me, people, loadPeople, can } = useAdmin();
  const editing = !!employee;
  const deps = useApi<{ departments: Dept[] }>("/api/admin/departments");
  const shifts = useApi<{ items: ShiftOpt[] }>("/api/admin/shifts");
  useEffect(() => loadPeople(), [loadPeople]);
  const [f, setF] = useState({
    name: employee?.name || "", email: employee?.email || "", password: "", employeeId: "", role: employee?.role || "employee",
    department: employee?.department || "", designation: employee?.designation || "", phone: employee?.phone || "",
    joiningDate: employee?.joiningDate || "", reportingManagerUid: employee?.reportingManagerUid || "", location: employee?.location || "", shiftId: employee?.shiftId || ""
  });
  const [photo, setPhoto] = useState<string | null | undefined>(undefined); // undefined = unchanged
  // New accounts: set a password now by default (the email link stays available). Edits: optional new password.
  const [inviteByEmail, setInviteByEmail] = useState(false);
  const [confirmPw, setConfirmPw] = useState("");
  const [ips, setIps] = useState<string[]>(employee?.allowedIps || []);
  // Network lock: Super Admin only, never on their own account (the server enforces the same).
  const canLockIp = me.role === "super_admin" && (!editing || employee!.uid !== me.uid);
  const ipsChanged = JSON.stringify(ips) !== JSON.stringify(employee?.allowedIps || []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF(v => ({ ...v, [k]: e.target.value }));
  const designations = useMemo(() => {
    const d = deps.data?.departments.find(x => x.name === f.department);
    return [...new Set([...(d?.designations || []), ...(people || []).filter(p => p.department === f.department).map(p => p.designation).filter(Boolean)])].sort();
  }, [deps.data, f.department, people]);
  const roles = editing && !me.assignableRoles.includes(employee!.role) ? [employee!.role, ...me.assignableRoles] : me.assignableRoles;
  const managers = (people || []).filter(p => p.active && p.uid !== employee?.uid).sort((a, b) => a.name.localeCompare(b.name));

  async function pickPhoto(file?: File) {
    if (!file) return;
    try { setPhoto(await toAvatar(file)); } catch (e) { toast.error("Couldn’t use that image", e instanceof Error ? e.message : undefined); }
  }

  async function submit(e: FormEvent) {
    e.preventDefault(); setError("");
    const settingPw = editing ? f.password.length > 0 : !inviteByEmail;
    if (settingPw && f.password.length < 8) return setError("Password must be at least 8 characters.");
    if (settingPw && f.password !== confirmPw) return setError("Passwords do not match.");
    setBusy(true);
    const common = {
      name: f.name.trim(), department: f.department.trim(), designation: f.designation.trim(), phone: f.phone.trim(),
      reportingManagerUid: f.reportingManagerUid || null, location: f.location || null, shiftId: f.shiftId || null,
      ...(photo !== undefined ? { photo: photo || "" } : {})
    };
    try {
      if (editing) {
        const body: Record<string, unknown> = { ...common, joiningDate: f.joiningDate || null };
        if (f.email.trim().toLowerCase() !== employee!.email) body.email = f.email.trim();
        if (f.role !== employee!.role) {
          if (!(await confirmDialog({ title: `Change role to ${ROLE_LABEL[f.role]}?`, body: "The person is signed out everywhere and gets the new role's access when they sign in again.", confirmLabel: "Change role", tone: "danger" }))) { setBusy(false); return; }
          body.role = f.role;
        }
        if (canLockIp && ipsChanged) body.allowedIps = ips;
        if (f.password) {
          if (!(await confirmDialog({ title: "Set a new password?", body: `${f.name || f.email} is signed out on every device and must sign in with the new password. Share it with them securely.`, confirmLabel: "Set password", tone: "danger" }))) { setBusy(false); return; }
          body.password = f.password;
        }
        await api.patch(`/api/admin/employees/${employee!.uid}`, body);
        toast.success("Employee updated", f.password ? `${f.name} · new password set` : f.name);
        onSaved(employee!.uid);
      } else {
        const r = await api.post("/api/admin/employees", { ...common, email: f.email.trim(), role: f.role, ...(f.joiningDate ? { joiningDate: f.joiningDate } : {}), ...(f.employeeId.trim() ? { employeeId: f.employeeId.trim() } : {}), ...(!inviteByEmail ? { password: f.password } : {}), ...(canLockIp && ips.length ? { allowedIps: ips } : {}) });
        if (r.sendResetEmail) {
          await sendPasswordResetEmail(auth, f.email.trim()).then(() => toast.success("Employee created", `${r.employeeId} · a set-password email was sent to ${f.email.trim()}`))
            .catch(() => toast.warning("Employee created", "The set-password email couldn’t be sent. Use “Send password reset” on their profile."));
        } else toast.success("Employee created", `${r.employeeId} · share the password securely`);
        loadPeople(true);
        onSaved(r.uid);
      }
    } catch (err) { setError(err instanceof Error ? err.message : "Couldn’t save"); }
    finally { setBusy(false); }
  }

  const shownPhoto = photo === undefined ? employee?.photo : photo;
  return <Modal title={editing ? `Edit ${employee!.name || employee!.email}` : "Add employee"} onClose={onClose} wide>
    <form onSubmit={submit} className="space-y-5">
      <div className="flex items-center gap-4">
        <Avatar name={f.name || f.email || "?"} size={64} src={shownPhoto} />
        <div className="flex flex-wrap gap-2">
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={e => void pickPhoto(e.target.files?.[0])} />
          <button type="button" onClick={() => fileRef.current?.click()} className="btn btn-outline btn-sm"><Icon name="photo_camera" size={16} />{shownPhoto ? "Change photo" : "Upload photo"}</button>
          {shownPhoto && <button type="button" onClick={() => setPhoto(null)} className="btn btn-ghost btn-sm"><Icon name="delete" size={16} />Remove</button>}
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div><label className="label" htmlFor="ef-name">Full name *</label><input id="ef-name" className="input" required minLength={2} maxLength={80} value={f.name} onChange={set("name")} /></div>
        <div><label className="label" htmlFor="ef-email">Work email *</label><input id="ef-email" className="input" type="email" required value={f.email} onChange={set("email")} autoComplete="off" /></div>
        {!editing && <div><label className="label" htmlFor="ef-id">Employee ID</label><input id="ef-id" className="input" placeholder="Auto (EMP0001…)" pattern="[A-Za-z0-9_\-]{2,24}" value={f.employeeId} onChange={set("employeeId")} /></div>}
        {editing && <div><span className="label">Employee ID</span><p className="input !bg-surface-2 text-muted">{employee!.employeeId}</p></div>}
        <div><label className="label" htmlFor="ef-role">Role</label>
          <select id="ef-role" className="input" value={f.role} onChange={set("role")} disabled={editing && employee!.uid === me.uid}>
            {roles.map(r => <option key={r} value={r} disabled={!me.assignableRoles.includes(r)}>{ROLE_LABEL[r] || r}</option>)}
          </select></div>
        <div><label className="label" htmlFor="ef-dep">Department</label>
          <input id="ef-dep" className="input" list="ef-deps" value={f.department} onChange={set("department")} placeholder="Choose or type" />
          <datalist id="ef-deps">{(deps.data?.departments || []).map(d => <option key={d.name} value={d.name} />)}</datalist></div>
        <div><label className="label" htmlFor="ef-des">Designation</label>
          <input id="ef-des" className="input" list="ef-desigs" value={f.designation} onChange={set("designation")} />
          <datalist id="ef-desigs">{designations.map(d => <option key={d} value={d} />)}</datalist></div>
        <div><label className="label" htmlFor="ef-phone">Phone</label><input id="ef-phone" className="input" type="tel" pattern="[+0-9 ()\-]{0,20}" value={f.phone} onChange={set("phone")} /></div>
        <div><label className="label" htmlFor="ef-join">Joining date</label><input id="ef-join" className="input" type="date" value={f.joiningDate} onChange={set("joiningDate")} /></div>
        <div><label className="label" htmlFor="ef-mgr">Reporting manager</label>
          <select id="ef-mgr" className="input" value={f.reportingManagerUid} onChange={set("reportingManagerUid")}>
            <option value="">— None —</option>{managers.map(p => <option key={p.uid} value={p.uid}>{p.name}{p.designation ? ` · ${p.designation}` : ""}</option>)}
          </select></div>
        <div><label className="label" htmlFor="ef-shift">Shift</label>
          <select id="ef-shift" className="input" value={f.shiftId} onChange={set("shiftId")}>
            <option value="">Company working hours</option>{(shifts.data?.items || []).map(s => <option key={s.id} value={s.id}>{s.name} ({s.start}–{s.end})</option>)}
          </select></div>
        <div><label className="label" htmlFor="ef-loc">Office location</label>
          <select id="ef-loc" className="input" value={f.location} onChange={set("location")}>
            <option value="">— None —</option>{me.locations.map(l => <option key={l} value={l}>{l}</option>)}
          </select>
          {!me.locations.length && can("settings.manage") && <p className="mt-1 text-xs text-subtle">Add locations in System Settings.</p>}</div>
      </div>
      {!editing && <fieldset className="space-y-3 rounded-xl border border-line p-4">
        <legend className="px-1 text-xs font-medium text-muted">Sign-in</legend>
        <label className="flex items-center gap-2 text-sm"><input type="radio" checked={!inviteByEmail} onChange={() => setInviteByEmail(false)} />Set a password now</label>
        <label className="flex items-center gap-2 text-sm"><input type="radio" checked={inviteByEmail} onChange={() => setInviteByEmail(true)} />Email them a link to choose their own password</label>
        {!inviteByEmail && <PasswordFields password={f.password} confirm={confirmPw} onPassword={set("password")} onConfirm={setConfirmPw} />}
      </fieldset>}
      {editing && employee!.uid !== me.uid && can("employees.edit") && <fieldset className="space-y-3 rounded-xl border border-line p-4">
        <legend className="px-1 text-xs font-medium text-muted">Password</legend>
        <p className="text-xs text-subtle">Leave empty to keep the current password. A new password signs them out on every device.</p>
        <PasswordFields password={f.password} confirm={confirmPw} onPassword={set("password")} onConfirm={setConfirmPw} optional />
      </fieldset>}
      {canLockIp && <fieldset className="space-y-3 rounded-xl border border-line p-4">
        <legend className="px-1 text-xs font-medium text-muted">Allowed IP addresses (device / network lock)</legend>
        <IpRules value={ips} onChange={setIps} lastIp={employee?.lastIp || null} name={f.name || f.email} />
      </fieldset>}
      {error && <Alert tone="rose">{error}</Alert>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} className="btn btn-outline">Cancel</button>
        <button disabled={busy} className="btn btn-primary"><Icon name={editing ? "save" : "person_add"} size={18} />{busy ? "Saving…" : editing ? "Save changes" : "Create employee"}</button>
      </div>
    </form>
  </Modal>;
}

function PasswordFields({ password, confirm, onPassword, onConfirm, optional }: { password: string; confirm: string; onPassword: (e: React.ChangeEvent<HTMLInputElement>) => void; onConfirm: (v: string) => void; optional?: boolean }) {
  return <div className="grid gap-3 sm:grid-cols-2">
    <div><label className="label" htmlFor="ef-pw">{optional ? "New password" : "Password *"}</label>
      <PasswordInput id="ef-pw" autoComplete="new-password" minLength={8} placeholder="At least 8 characters" value={password} onChange={onPassword} required={!optional} /></div>
    <div><label className="label" htmlFor="ef-pw2">Confirm password{optional ? "" : " *"}</label>
      <PasswordInput id="ef-pw2" autoComplete="new-password" value={confirm} onChange={e => onConfirm(e.target.value)} required={!optional || password.length > 0} /></div>
  </div>;
}

/**
 * Edits the account's IP allow-list. Empty = can sign in from anywhere. The address is the network's public IP
 * (office Wi-Fi / broadband), which is what the server sees; a browser can't reveal a device's own LAN address.
 */
function IpRules({ value, onChange, lastIp, name }: { value: string[]; onChange: (v: string[]) => void; lastIp: string | null; name: string }) {
  const [draft, setDraft] = useState("");
  const [kind, setKind] = useState<"v6" | "v4">("v6");
  const [err, setErr] = useState("");
  const [mine, setMine] = useState<string | null>(null);
  useEffect(() => { monitoringFetch("/api/auth/check", undefined, "GET").then(r => setMine(r.ip || null)).catch(() => {}); }, []);
  // IPv6 box: "::/64" is already shown, so only the network part (first four groups) is typed. A full address
  // pasted from ipconfig works too. An IPv6 typed into the IPv4 box is treated the same way.
  const fromDraft = (raw: string) => kind === "v6" || raw.includes(":") ? ipv6NetworkRule(raw) : parseIpRule(raw);
  const preview = draft.trim() ? fromDraft(draft) : null;
  function addDraft() {
    if (kind === "v6" && !ipv6NetworkRule(draft)) {
      setErr(/^\s*(192\.168\.|10\.|fe80)/i.test(draft) ? "That’s a local address from ipconfig. Use the line “IPv6 Address” that starts with 2… (e.g. 2401:4900:8f5c:54d4)." : "Type the first four parts of the IPv6 address, e.g. 2401:4900:8f5c:54d4 (or paste the whole “IPv6 Address” from ipconfig).");
      return;
    }
    add(preview || draft);
  }
  function add(raw: string) {
    setErr("");
    const r = parseIpRule(raw);
    if (!r) return setErr("Enter the network’s public IPv4, e.g. 49.36.12.7, or a range like 49.36.12.0/24. Local addresses (192.168.x.x) don’t work.");
    if (/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|127\.|fe80:|::1$)/.test(r)) return setErr("That’s a local address inside your router (from ipconfig). Use the network’s public IP: click “Add your current IP” while on that network, or search “what is my ip”.");
    if (value.includes(r)) return setDraft("");
    if (value.length >= MAX_IP_RULES) return setErr(`At most ${MAX_IP_RULES} addresses.`);
    onChange([...value, r]); setDraft("");
  }
  // IPv6 devices rotate their own address, so suggest the whole /64 network instead of one address.
  const asRule = (ip: string, label: string) => { const net = ipv6Network64(ip); return net ? { ip: net, label: `${label} (network)` } : { ip, label }; };
  const suggest = [lastIp && asRule(lastIp, `${name || "their"} last used IP`), mine && asRule(mine, "your current IP")]
    .filter((x, i, all): x is { ip: string; label: string } => !!x && !!parseIpRule(x.ip) && !value.includes(parseIpRule(x.ip)!) && all.findIndex(y => y && y.ip === x.ip) === i);
  return <div className="space-y-3">
    <p className="text-xs text-subtle">Leave empty to allow sign-in from any network. With addresses listed, this person can only use the app from those networks; other networks are blocked and you get a security alert.</p>
    {value.length > 0 && <ul className="flex flex-wrap gap-2">{value.map(ip => <li key={ip} className="flex items-center gap-1 rounded-lg bg-surface-2 py-1 pl-3 pr-1 font-mono text-xs">
      {ip}<button type="button" className="rounded p-0.5 text-subtle hover:text-rose-600" onClick={() => onChange(value.filter(x => x !== ip))} aria-label={`Remove ${ip}`}><Icon name="close" size={16} /></button>
    </li>)}</ul>}
    <div className="inline-flex rounded-lg border border-line p-0.5 text-xs" role="radiogroup" aria-label="Address type">
      {([["v6", "IPv6 network"], ["v4", "IPv4 address"]] as const).map(([k, label]) => <button key={k} type="button" role="radio" aria-checked={kind === k}
        className={`rounded-md px-3 py-1 font-medium ${kind === k ? "bg-brand-soft text-brand-fg" : "text-muted hover:text-fg"}`} onClick={() => { setKind(k); setErr(""); }}>{label}</button>)}
    </div>
    <div className="flex gap-2">
      <div className="relative min-w-0 flex-1">
        <input className={`input font-mono ${kind === "v6" ? "!pr-16" : ""}`} value={draft} maxLength={64}
          placeholder={kind === "v6" ? "2401:4900:8f5c:54d4" : "49.36.12.7 or 49.36.12.0/24"}
          aria-label={kind === "v6" ? "IPv6 network: first four parts" : "IPv4 address or range"} aria-describedby="ef-ip-hint"
          onChange={e => setDraft(e.target.value)} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); addDraft(); } }} />
        {kind === "v6" && <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 font-mono text-sm text-subtle" aria-hidden>::/64</span>}
      </div>
      <button type="button" className="btn btn-outline" onClick={addDraft} disabled={!draft.trim()}><Icon name="add" size={18} />Add</button>
    </div>
    <p id="ef-ip-hint" className="text-xs text-subtle">
      {preview ? <>Will be added as <span className="font-mono text-fg">{preview}</span></>
        : kind === "v6" ? <>From <code>ipconfig</code>, copy the first four parts of “IPv6 Address” (e.g. <span className="font-mono">2401:4900:8f5c:54d4</span>) — or paste the whole line.</>
          : <>Search “what is my ip” on the office network. Don’t use 192.168.x.x from <code>ipconfig</code>.</>}
    </p>
    {suggest.length > 0 && <div className="flex flex-wrap gap-2">{suggest.map(s => <button key={s.ip} type="button" className="btn btn-ghost btn-sm" onClick={() => add(s.ip)}>
      <Icon name="add" size={16} />Add {s.label} <span className="font-mono">{s.ip}</span></button>)}</div>}
    {err && <p className="text-xs text-rose-600 dark:text-rose-400">{err}</p>}
    {value.length > 0 && <p className="text-xs text-amber-700 dark:text-amber-300">Home and mobile-data IPs usually change every few days; use the office’s fixed (static) IP so they aren’t locked out.</p>}
  </div>;
}
