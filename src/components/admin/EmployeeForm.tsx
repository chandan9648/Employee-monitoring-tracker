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

export type AdminEmployee = {
  uid: string; employeeId: string; email: string; name: string; phone: string; department: string; designation: string; role: string; active: boolean;
  photo: string | null; joiningDate: string | null; reportingManagerUid: string | null; reportingManager: string | null; location: string | null; shiftId: string | null;
  leaveQuota: Record<string, number> | null; createdAt: number | null;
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
        if (f.password) {
          if (!(await confirmDialog({ title: "Set a new password?", body: `${f.name || f.email} is signed out on every device and must sign in with the new password. Share it with them securely.`, confirmLabel: "Set password", tone: "danger" }))) { setBusy(false); return; }
          body.password = f.password;
        }
        await api.patch(`/api/admin/employees/${employee!.uid}`, body);
        toast.success("Employee updated", f.password ? `${f.name} · new password set` : f.name);
        onSaved(employee!.uid);
      } else {
        const r = await api.post("/api/admin/employees", { ...common, email: f.email.trim(), role: f.role, ...(f.joiningDate ? { joiningDate: f.joiningDate } : {}), ...(f.employeeId.trim() ? { employeeId: f.employeeId.trim() } : {}), ...(!inviteByEmail ? { password: f.password } : {}) });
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
