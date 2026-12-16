"use client";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { Alert, Modal } from "@/components/ui/ui";
import { monitoringFetch } from "@/lib/monitoring/client";
import type { EmployeeRow, Member } from "@/types/api";

/** Team list with live status and today's totals; refreshes on an interval. */
export function useEmployees(refreshMs = 15_000) {
  const [employees, setEmployees] = useState<EmployeeRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try { const r = await monitoringFetch("/api/admin/employees", undefined, "GET"); setEmployees(r.employees); setError(""); }
    catch (e) { setError(e instanceof Error ? e.message : "Unable to load employees."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); if (!refreshMs) return; const t = setInterval(load, refreshMs); return () => clearInterval(t); }, [load, refreshMs]);
  return { employees, loading, error, reload: load };
}

const genPassword = () => {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789@#$%";
  const a = new Uint32Array(12); crypto.getRandomValues(a);
  return Array.from(a, n => chars[n % chars.length]).join("");
};

/** Create (no `employee`) or edit (with `employee`) a team member. */
export function EmployeeFormModal({ actorRole, employee, onClose, onSaved }: { actorRole: string; employee?: Member; onClose: () => void; onSaved: () => void }) {
  const editing = !!employee;
  const [form, setForm] = useState({
    name: employee?.name || "", email: employee?.email || "", password: editing ? "" : genPassword(), role: employee?.role || "employee",
    department: employee?.department || "", designation: employee?.designation || "", phone: employee?.phone || ""
  });
  const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [created, setCreated] = useState(false);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm(f => ({ ...f, [k]: e.target.value }));
  const canPickAdmin = actorRole === "admin";

  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError("");
    try {
      if (editing) {
        const { name, role, department, designation, phone } = form;
        await monitoringFetch("/api/admin/employees", { uid: employee!.uid, name, department, designation, phone, ...(role !== employee!.role ? { role } : {}) }, "PATCH");
        onSaved();
      } else {
        await monitoringFetch("/api/admin/employees", form);
        setCreated(true); onSaved();
      }
    } catch (err) { setError(err instanceof Error ? err.message : "Could not save."); }
    finally { setBusy(false); }
  }

  if (created) return <Modal title="Employee created" onClose={onClose}>
    <Alert tone="green">{form.name}’s account is ready. Share these sign-in details privately — the password won’t be shown again.</Alert>
    <CopyBox text={`Sign in at: ${location.origin}\nEmail: ${form.email}\nTemporary password: ${form.password}`} />
    <button onClick={onClose} className="btn btn-primary mt-4 w-full">Done</button>
  </Modal>;

  return <Modal title={editing ? `Edit ${employee!.name || employee!.email}` : "Add employee"} onClose={onClose} wide>
    <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
      <div className="sm:col-span-2"><label className="label" htmlFor="f-name">Full name *</label><input id="f-name" className="input" value={form.name} onChange={set("name")} required minLength={2} autoFocus /></div>
      <div><label className="label" htmlFor="f-email">Work email *</label><input id="f-email" className="input disabled:opacity-60" type="email" value={form.email} onChange={set("email")} required disabled={editing} /></div>
      <div><label className="label" htmlFor="f-phone">Phone</label><input id="f-phone" className="input" type="tel" value={form.phone} onChange={set("phone")} /></div>
      <div><label className="label" htmlFor="f-dept">Department</label><input id="f-dept" className="input" placeholder="e.g. Sales" value={form.department} onChange={set("department")} /></div>
      <div><label className="label" htmlFor="f-desig">Designation</label><input id="f-desig" className="input" placeholder="e.g. Sales Executive" value={form.designation} onChange={set("designation")} /></div>
      <div><label className="label" htmlFor="f-role">Role *</label>
        <select id="f-role" className="input" value={form.role} onChange={set("role")} disabled={editing && !canPickAdmin && (employee!.role === "admin" || employee!.role === "hr")}>
          <option value="employee">Employee — monitored</option>
          <option value="manager">Manager — monitored</option>
          {canPickAdmin && <option value="hr">HR — can view monitoring</option>}
          {canPickAdmin && <option value="admin">Admin — full access</option>}
        </select></div>
      {!editing && <div><label className="label" htmlFor="f-pw">Temporary password *</label>
        <div className="flex gap-2"><input id="f-pw" className="input font-mono" value={form.password} onChange={set("password")} required minLength={8} autoComplete="new-password" />
          <button type="button" className="btn btn-outline !px-2.5" onClick={() => setForm(f => ({ ...f, password: genPassword() }))} title="Generate a new password" aria-label="Generate password"><Icon name="autorenew" size={18} /></button></div></div>}
      {editing && form.role !== employee!.role && <div className="sm:col-span-2"><Alert tone="blue">Changing the role signs {employee!.name || "this user"} out; they’ll get the new access on next sign-in.</Alert></div>}
      {error && <div className="sm:col-span-2"><Alert tone="rose">{error}</Alert></div>}
      <div className="flex justify-end gap-2 sm:col-span-2">
        <button type="button" onClick={onClose} className="btn btn-outline">Cancel</button>
        <button disabled={busy} className="btn btn-primary"><Icon name={editing ? "save" : "person_add"} size={18} />{busy ? "Saving…" : editing ? "Save changes" : "Create employee"}</button>
      </div>
    </form>
  </Modal>;
}

export function ResetPasswordModal({ employee, onClose }: { employee: Member; onClose: () => void }) {
  const [password, setPassword] = useState(genPassword());
  const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [done, setDone] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError("");
    try { await monitoringFetch("/api/admin/employees", { uid: employee.uid, password }, "PATCH"); setDone(true); }
    catch (err) { setError(err instanceof Error ? err.message : "Could not reset password."); }
    finally { setBusy(false); }
  }
  return <Modal title={`Reset password — ${employee.name || employee.email}`} onClose={onClose}>
    {done ? <>
      <Alert tone="green">Password reset. {employee.name || "They"} have been signed out everywhere.</Alert>
      <CopyBox text={`Email: ${employee.email}\nNew password: ${password}`} />
      <button onClick={onClose} className="btn btn-primary mt-4 w-full">Done</button>
    </> : <form onSubmit={submit} className="space-y-3">
      <div><label className="label" htmlFor="rp">New password</label>
        <div className="flex gap-2"><input id="rp" className="input font-mono" value={password} onChange={e => setPassword(e.target.value)} minLength={8} required />
          <button type="button" className="btn btn-outline !px-2.5" onClick={() => setPassword(genPassword())} aria-label="Generate password"><Icon name="autorenew" size={18} /></button></div></div>
      {error && <Alert tone="rose">{error}</Alert>}
      <button disabled={busy} className="btn btn-primary w-full"><Icon name="lock_reset" size={18} />{busy ? "Resetting…" : "Reset password"}</button>
    </form>}
  </Modal>;
}

function CopyBox({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return <div className="relative mt-4 rounded-lg border border-line bg-surface-2 p-3 pr-12">
    <pre className="whitespace-pre-wrap font-mono text-xs">{text}</pre>
    <button onClick={() => { void navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1500); }}
      className="btn btn-ghost absolute right-2 top-2 !p-1.5" aria-label="Copy"><Icon name={copied ? "check" : "content_copy"} size={18} /></button>
  </div>;
}

/** Enable/disable with confirmation. Returns a handler. */
export function useToggleDisabled(onDone: () => void) {
  return async (e: Member) => {
    if (!confirm(`${e.disabled ? "Enable" : "Disable"} sign-in for ${e.name || e.email}?${e.disabled ? "" : " They’ll be signed out immediately."}`)) return;
    try { await monitoringFetch("/api/admin/employees", { uid: e.uid, disabled: !e.disabled }, "PATCH"); onDone(); }
    catch (err) { alert(err instanceof Error ? err.message : "Update failed"); }
  };
}

/** Downloads rows as a CSV file (opens in Excel / Google Sheets). */
export function downloadCsv(filename: string, header: string[], rows: (string | number)[][]) {
  const esc = (v: string | number) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const csv = [header, ...rows].map(r => r.map(esc).join(",")).join("\n");
  const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: filename });
  a.click(); URL.revokeObjectURL(url);
}
