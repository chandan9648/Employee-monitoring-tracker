"use client";
import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Icon } from "@/components/ui/Icon";
import { Avatar, Card, ErrorBox, Field, Loading, Pill, StatusBadge, roleTone } from "@/components/ui/ui";
import { RangePicker, ReportBody, sessionStatus, useReport } from "@/components/reports/ActivityReport";
import { EmployeeFormModal, ResetPasswordModal, useToggleDisabled } from "@/components/admin/EmployeeForms";
import { useAuth } from "@/components/auth/AuthGate";
import { fmtDT } from "@/lib/format";
import { isAdminRole } from "@/lib/monitoring/useAuthClaims";

export default function EmployeeDetailPage() {
  const { uid } = useParams<{ uid: string }>();
  const { user, claims } = useAuth();
  const r = useReport(`/api/admin/employees/${encodeURIComponent(uid)}`);
  const [modal, setModal] = useState<"edit" | "reset" | null>(null);
  const toggle = useToggleDisabled(() => void r.reload());

  const back = <Link href="/admin/employees" className="inline-flex items-center gap-1 text-sm text-muted hover:text-fg"><Icon name="arrow_back" size={18} />Employees</Link>;
  if (!r.data) return <>{back}{r.error ? <ErrorBox {...r.error} /> : <Loading />}</>;
  const e = r.data.employee;
  const latest = r.data.sessions[0];
  const live = e.disabled ? "disabled" : latest ? (sessionStatus(latest) === "ended" ? "offline" : sessionStatus(latest)) : "offline";
  const canManage = claims.role === "admin" || !isAdminRole(e.role);

  return <>
    {back}
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-4">
          <Avatar name={e.name || e.email} size={60} />
          <div>
            <div className="flex flex-wrap items-center gap-2"><h1 className="text-2xl font-semibold tracking-tight">{e.name || e.email}</h1><StatusBadge status={live} /></div>
            <p className="text-sm text-muted">{[e.designation, e.department].filter(Boolean).join(" · ") || e.email}</p>
            <div className="mt-2 flex flex-wrap gap-2"><Pill tone={roleTone(e.role)}>{e.role}</Pill>{e.disabled && <StatusBadge status="disabled" />}</div>
          </div>
        </div>
        {canManage && <div className="flex flex-wrap gap-2">
          <button onClick={() => setModal("edit")} className="btn btn-outline"><Icon name="edit" size={18} />Edit</button>
          <button onClick={() => setModal("reset")} className="btn btn-outline"><Icon name="lock_reset" size={18} />Reset password</button>
          {e.uid !== user.uid && <button onClick={() => void toggle(e)} className={`btn ${e.disabled ? "btn-success" : "btn-outline !text-rose-600 dark:!text-rose-400"}`}><Icon name={e.disabled ? "check_circle" : "block"} size={18} />{e.disabled ? "Enable" : "Disable"}</button>}
        </div>}
      </div>
      <dl className="mt-6 grid gap-5 border-t border-line pt-5 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Email" value={<a href={`mailto:${e.email}`} className="text-brand-fg hover:underline">{e.email}</a>} />
        <Field label="Phone" value={e.phone ? <a href={`tel:${e.phone}`} className="text-brand-fg hover:underline">{e.phone}</a> : "—"} />
        <Field label="Last seen" value={fmtDT(latest?.lastHeartbeatAt)} />
        <Field label="Current device" value={latest?.device ? [latest.device.browser, latest.device.os, latest.device.deviceType].filter(Boolean).join(" · ") : "—"} />
        <Field label="Last sign-in" value={fmtDT(e.lastSignInAt)} />
        <Field label="Account created" value={fmtDT(e.createdAt)} />
        <Field label="Employee ID" value={<span className="font-mono text-xs">{e.employeeId}</span>} />
        <Field label="Account" value={e.disabled ? <span className="text-rose-600 dark:text-rose-400">Disabled</span> : <span className="text-emerald-600 dark:text-emerald-400">Enabled</span>} />
      </dl>
    </Card>

    <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-semibold">Activity</h2><RangePicker r={r} /></div>
    <ReportBody r={r} />

    {modal === "edit" && <EmployeeFormModal actorRole={claims.role} employee={e} onClose={() => setModal(null)} onSaved={() => { setModal(null); void r.reload(); }} />}
    {modal === "reset" && <ResetPasswordModal employee={e} onClose={() => setModal(null)} />}
  </>;
}
