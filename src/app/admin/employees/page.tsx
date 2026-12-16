"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/ui/Icon";
import { Avatar, Card, Empty, ErrorBox, Loading, PageHeader, Pill, Segmented, StatusBadge, roleTone } from "@/components/ui/ui";
import { EmployeeFormModal, ResetPasswordModal, downloadCsv, useEmployees, useToggleDisabled } from "@/components/admin/EmployeeForms";
import { useAuth } from "@/components/auth/AuthGate";
import { fmtDT, fmtDur } from "@/lib/format";
import { isAdminRole } from "@/lib/monitoring/useAuthClaims";
import type { EmployeeRow } from "@/types/api";

type Tab = "staff" | "admins";

export default function EmployeesPage() {
  const { user, claims } = useAuth();
  const router = useRouter();
  const { employees, loading, error, reload } = useEmployees();
  const toggle = useToggleDisabled(() => void reload());
  const [tab, setTab] = useState<Tab>("staff");
  const [q, setQ] = useState("");
  const [dept, setDept] = useState("");
  const [status, setStatus] = useState("");
  const [modal, setModal] = useState<{ kind: "add" } | { kind: "edit" | "reset"; e: EmployeeRow } | null>(null);
  const [menu, setMenu] = useState("");

  const staff = employees.filter(e => !isAdminRole(e.role));
  const admins = employees.filter(e => isAdminRole(e.role));
  const departments = useMemo(() => [...new Set(staff.map(e => e.department).filter(Boolean))].sort(), [staff]);
  const list = (tab === "staff" ? staff : admins).filter(e => {
    const s = q.trim().toLowerCase();
    return (!s || [e.name, e.email, e.department, e.designation, e.phone].some(v => v.toLowerCase().includes(s)))
      && (!dept || e.department === dept) && (!status || e.live.status === status);
  });
  const canManage = (e: EmployeeRow) => claims.role === "admin" || !isAdminRole(e.role);

  function exportCsv() {
    downloadCsv(`employees-${new Date().toISOString().slice(0, 10)}.csv`,
      ["Name", "Email", "Phone", "Role", "Department", "Designation", "Status", "Active today", "Idle today", "Break today", "Last sign-in", "Account"],
      list.map(e => [e.name, e.email, e.phone, e.role, e.department, e.designation, e.live.status, fmtDur(e.today.activeSeconds), fmtDur(e.today.idleSeconds), fmtDur(e.today.breakSeconds), fmtDT(e.lastSignInAt), e.disabled ? "Disabled" : "Enabled"]));
  }

  if (loading) return <Loading />;
  return <>
    <PageHeader title="Employees" subtitle="Add people, edit their details and manage their sign-in."
      actions={<><button onClick={exportCsv} className="btn btn-outline" disabled={!list.length}><Icon name="download" size={18} />Export CSV</button>
        <button onClick={() => setModal({ kind: "add" })} className="btn btn-primary"><Icon name="person_add" size={18} />Add employee</button></>} />
    {error && <ErrorBox message={error} />}

    <Card bodyClass="p-0">
      <div className="flex flex-wrap items-center gap-3 border-b border-line p-4">
        <Segmented value={tab} onChange={v => { setTab(v); setStatus(""); setDept(""); }} options={[["staff", `Staff (${staff.length})`], ["admins", `Admin & HR (${admins.length})`]]} />
        <div className="relative min-w-52 flex-1"><Icon name="search" size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-subtle" />
          <input className="input !py-2 !pl-10" placeholder="Search name, email, phone, department…" value={q} onChange={e => setQ(e.target.value)} /></div>
        {tab === "staff" && <>
          <select className="input !w-auto !py-2" value={dept} onChange={e => setDept(e.target.value)} aria-label="Department">
            <option value="">All departments</option>{departments.map(d => <option key={d}>{d}</option>)}</select>
          <select className="input !w-auto !py-2" value={status} onChange={e => setStatus(e.target.value)} aria-label="Status">
            <option value="">Any status</option><option value="active">Active</option><option value="idle">Idle</option><option value="on_break">On break</option><option value="offline">Offline</option><option value="disabled">Disabled</option></select>
        </>}
      </div>

      {!list.length ? <Empty icon={q || dept || status ? "search_off" : "group_add"} title={q || dept || status ? "No one matches these filters" : "No employees yet"}>
        {!(q || dept || status) && "Click “Add employee” to create the first account."}</Empty>
      : <div className="overflow-x-auto"><table className="table">
        <thead><tr><th>Name</th><th>Role</th><th>Department</th>{tab === "staff" && <><th>Status</th><th>Active today</th><th>Break today</th></>}<th>Last sign-in</th><th className="text-right">Actions</th></tr></thead>
        <tbody>{list.map(e => <tr key={e.uid} className={`${tab === "staff" ? "cursor-pointer hover:bg-surface-2" : ""} ${e.disabled ? "opacity-60" : ""}`} onClick={() => tab === "staff" && router.push(`/admin/employees/${e.uid}`)}>
          <td><div className="flex items-center gap-3"><Avatar name={e.name || e.email} size={34} />
            <div className="min-w-0"><div className="truncate font-medium">{e.name || "—"}{e.uid === user.uid && <span className="ml-1.5 text-xs text-brand-fg">(you)</span>}</div><div className="truncate text-xs text-subtle">{e.email}</div></div></div></td>
          <td><Pill tone={roleTone(e.role)}>{e.role}</Pill></td>
          <td><div>{e.department || "—"}</div>{e.designation && <div className="text-xs text-subtle">{e.designation}</div>}</td>
          {tab === "staff" && <><td><StatusBadge status={e.live.status} /></td><td>{fmtDur(e.today.activeSeconds)}</td><td>{fmtDur(e.today.breakSeconds)}</td></>}
          <td className="whitespace-nowrap text-muted">{fmtDT(e.lastSignInAt)}</td>
          <td className="text-right" onClick={ev => ev.stopPropagation()}>
            <div className="relative inline-flex items-center gap-1">
              {tab === "staff" && <button onClick={() => router.push(`/admin/employees/${e.uid}`)} className="btn btn-ghost btn-sm" title="View details"><Icon name="visibility" size={18} /></button>}
              {canManage(e) && <button onClick={() => setMenu(menu === e.uid ? "" : e.uid)} className="btn btn-ghost btn-sm" aria-label="More actions"><Icon name="more_vert" size={18} /></button>}
              {menu === e.uid && <div className="card absolute right-0 top-9 z-10 w-48 p-1 text-left" onMouseLeave={() => setMenu("")}>
                <MenuItem icon="edit" onClick={() => { setMenu(""); setModal({ kind: "edit", e }); }}>Edit details</MenuItem>
                <MenuItem icon="lock_reset" onClick={() => { setMenu(""); setModal({ kind: "reset", e }); }}>Reset password</MenuItem>
                {e.uid !== user.uid && <MenuItem icon={e.disabled ? "check_circle" : "block"} danger={!e.disabled} onClick={() => { setMenu(""); void toggle(e); }}>{e.disabled ? "Enable sign-in" : "Disable sign-in"}</MenuItem>}
              </div>}
            </div>
          </td>
        </tr>)}</tbody>
      </table></div>}
    </Card>

    {modal?.kind === "add" && <EmployeeFormModal actorRole={claims.role} onClose={() => setModal(null)} onSaved={() => void reload()} />}
    {modal?.kind === "edit" && <EmployeeFormModal actorRole={claims.role} employee={modal.e} onClose={() => setModal(null)} onSaved={() => { setModal(null); void reload(); }} />}
    {modal?.kind === "reset" && <ResetPasswordModal employee={modal.e} onClose={() => setModal(null)} />}
  </>;
}

function MenuItem({ icon, children, onClick, danger }: { icon: string; children: React.ReactNode; onClick: () => void; danger?: boolean }) {
  return <button onClick={onClick} className={`flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-surface-2 ${danger ? "text-rose-600 dark:text-rose-400" : ""}`}><Icon name={icon} size={18} />{children}</button>;
}
