"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Icon } from "@/components/ui/Icon";
import { Avatar, Card, Empty, ErrorBox, PageHeader, Pill, StatCard, StatusBadge, roleTone } from "@/components/ui/ui";
import { Skeleton, confirmDialog, toast } from "@/components/ui/feedback";
import { useAdmin } from "@/components/admin/AdminShell";
import { type AdminEmployee, EmployeeForm, sendResetEmail } from "@/components/admin/EmployeeForm";
import { Pagination, SearchInput, TableWrap } from "@/components/admin/kit";
import { api, useApi } from "@/lib/useApi";

type ListResp = { items: AdminEmployee[]; total: number; page: number; pages: number; pageSize: number; facets: { departments: string[]; designations: string[]; locations: string[] }; counts: { staff: number; activeStaff: number; inactive: number; admins: number } };

export default function EmployeesPage() {
  const { can, me, loadPeople } = useAdmin();
  const router = useRouter();
  const sp = useSearchParams();
  const [q, setQ] = useState(""); const [debounced, setDebounced] = useState("");
  const [role, setRole] = useState("staff"); const [dep, setDep] = useState(""); const [status, setStatus] = useState(""); const [loc, setLoc] = useState("");
  const [sort, setSort] = useState("name"); const [dir, setDir] = useState<"asc" | "desc">("asc");
  const [page, setPage] = useState(1);
  const [modal, setModal] = useState<{ kind: "add" } | { kind: "edit"; e: AdminEmployee } | null>(sp.get("new") === "1" ? { kind: "add" } : null);
  useEffect(() => { const t = setTimeout(() => { setDebounced(q); setPage(1); }, 250); return () => clearTimeout(t); }, [q]);
  const qs = new URLSearchParams({ q: debounced, role, department: dep, status, location: loc, sort, dir, page: String(page), pageSize: "20" });
  const r = useApi<ListResp>(`/api/admin/employees?${qs}`);
  const d = r.data;
  const reload = () => { void r.reload(); loadPeople(true); };

  const sortBy = (k: string) => { if (sort === k) setDir(x => (x === "asc" ? "desc" : "asc")); else { setSort(k); setDir("asc"); } };
  const Th = ({ k, label }: { k: string; label: string }) => <th aria-sort={sort === k ? (dir === "asc" ? "ascending" : "descending") : "none"}>
    <button className="inline-flex items-center gap-1 uppercase hover:text-fg" onClick={() => sortBy(k)}>{label}<Icon name={sort === k ? (dir === "asc" ? "arrow_upward" : "arrow_downward") : "unfold_more"} size={14} /></button></th>;

  async function toggleActive(e: AdminEmployee) {
    const deactivate = e.active;
    if (deactivate && !(await confirmDialog({ title: `Deactivate ${e.name || e.email}?`, body: "They are signed out everywhere and can’t sign in until reactivated. Their history is kept.", confirmLabel: "Deactivate", tone: "danger" }))) return;
    try { await api.patch(`/api/admin/employees/${e.uid}`, { disabled: deactivate }); toast.success(deactivate ? "Employee deactivated" : "Employee reactivated", e.name); reload(); }
    catch (err) { toast.error("Couldn’t update", err instanceof Error ? err.message : undefined); }
  }
  async function remove(e: AdminEmployee) {
    if (!(await confirmDialog({ title: `Delete ${e.name || e.email}?`, body: "This deletes their sign-in account permanently and ends their sessions. Attendance, activity and audit history are kept. Deactivate instead if they may return.", confirmLabel: "Delete account", tone: "danger" }))) return;
    try { await api.del(`/api/admin/employees/${e.uid}`); toast.success("Account deleted", e.name); reload(); }
    catch (err) { toast.error("Couldn’t delete", err instanceof Error ? err.message : undefined); }
  }
  async function sync() {
    try { const x = await api.post("/api/admin/employees/sync", {}); toast.success("Directory synced", `${x.count} accounts read from Firebase Authentication`); reload(); }
    catch (err) { toast.error("Sync failed", err instanceof Error ? err.message : undefined); }
  }

  return <div className="space-y-6">
    <PageHeader title="Employee Management" subtitle="Accounts, profiles, reporting lines and access"
      actions={<>
        {can("employees.edit") && <button onClick={() => void sync()} className="btn btn-outline" title="Re-read roles and accounts from Firebase Authentication"><Icon name="sync" size={18} />Sync accounts</button>}
        {can("employees.create") && <button onClick={() => setModal({ kind: "add" })} className="btn btn-accent"><Icon name="person_add" size={18} />Add employee</button>}
      </>} />

    {d && <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <StatCard icon="group" tone="blue" label="Monitored staff" value={d.counts.staff} sub="Employees and managers" />
      <StatCard icon="how_to_reg" tone="green" label="Active staff" value={d.counts.activeStaff} />
      <StatCard icon="block" tone="slate" label="Inactive accounts" value={d.counts.inactive} />
      <StatCard icon="admin_panel_settings" tone="violet" label="Admin & HR accounts" value={d.counts.admins} sub="Not counted as employees" />
    </div>}

    <Card bodyClass="p-0">
      <div className="flex flex-wrap items-center gap-2 border-b border-line p-4">
        <SearchInput value={q} onChange={setQ} placeholder="Search name, email, ID, phone…" />
        <select className="input !w-auto !py-2" value={role} onChange={e => { setRole(e.target.value); setPage(1); }} aria-label="Role">
          <option value="staff">Staff (employees, managers & tech)</option><option value="">Everyone</option><option value="employee">Employees</option><option value="manager">Managers</option><option value="tech">Tech team</option><option value="admins">Admin & HR</option>
        </select>
        <select className="input !w-auto !py-2" value={dep} onChange={e => { setDep(e.target.value); setPage(1); }} aria-label="Department">
          <option value="">All departments</option>{d?.facets.departments.map(x => <option key={x} value={x}>{x}</option>)}<option value="__none">No department</option>
        </select>
        <select className="input !w-auto !py-2" value={status} onChange={e => { setStatus(e.target.value); setPage(1); }} aria-label="Status">
          <option value="">Any status</option><option value="active">Active</option><option value="inactive">Inactive</option>
        </select>
        {!!d?.facets.locations.length && <select className="input !w-auto !py-2" value={loc} onChange={e => { setLoc(e.target.value); setPage(1); }} aria-label="Location">
          <option value="">All locations</option>{d.facets.locations.map(x => <option key={x} value={x}>{x}</option>)}
        </select>}
      </div>
      {r.error ? <div className="p-4"><ErrorBox {...r.error} /></div> : !d ? <div className="space-y-2 p-4">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-12 w-full" />)}</div>
        : !d.items.length ? <Empty icon="person_search" title="No employees match">Change the search or filters{can("employees.create") ? ", or add a new employee" : ""}.</Empty>
        : <TableWrap><table className="table">
          <thead><tr><Th k="name" label="Employee" /><Th k="employeeId" label="ID" /><Th k="department" label="Department" /><Th k="designation" label="Designation" /><th>Manager</th><Th k="role" label="Role" /><Th k="joiningDate" label="Joined" /><th>Status</th><th className="text-right">Actions</th></tr></thead>
          <tbody>{d.items.map(e => <tr key={e.uid} className="hover:bg-surface-2/60">
            <td><Link href={`/admin/employees/${e.uid}`} className="flex items-center gap-3"><Avatar name={e.name || e.email} src={e.photo} size={34} /><span className="min-w-0"><span className="block truncate font-medium hover:underline">{e.name || "—"}</span><span className="block truncate text-xs text-subtle">{e.email}</span></span></Link></td>
            <td className="font-mono text-xs">{e.employeeId}</td>
            <td>{e.department || <span className="text-subtle">—</span>}</td>
            <td>{e.designation || <span className="text-subtle">—</span>}</td>
            <td className="text-muted">{e.reportingManager || "—"}</td>
            <td><Pill tone={roleTone(e.role)}>{e.role.replace("_", " ")}</Pill></td>
            <td className="whitespace-nowrap text-muted">{e.joiningDate || "—"}</td>
            <td><StatusBadge status={e.active ? "enabled" : "inactive"} /></td>
            <td><div className="flex justify-end gap-1">
              <button onClick={() => router.push(`/admin/employees/${e.uid}`)} className="btn btn-ghost btn-sm" title="View profile" aria-label={`View ${e.name}`}><Icon name="visibility" size={18} /></button>
              {can("employees.edit") && <button onClick={() => setModal({ kind: "edit", e })} className="btn btn-ghost btn-sm" title="Edit" aria-label={`Edit ${e.name}`}><Icon name="edit" size={18} /></button>}
              {can("employees.edit") && <button onClick={() => void sendResetEmail(e.uid)} className="btn btn-ghost btn-sm" title="Send password reset email" aria-label={`Send password reset to ${e.name}`}><Icon name="lock_reset" size={18} /></button>}
              {can("employees.deactivate") && e.uid !== me.uid && <button onClick={() => void toggleActive(e)} className="btn btn-ghost btn-sm" title={e.active ? "Deactivate" : "Reactivate"} aria-label={e.active ? `Deactivate ${e.name}` : `Reactivate ${e.name}`}><Icon name={e.active ? "person_off" : "person_check"} size={18} /></button>}
              {can("employees.deactivate") && e.uid !== me.uid && <button onClick={() => void remove(e)} className="btn btn-ghost btn-sm text-rose-600 dark:text-rose-400" title="Delete account" aria-label={`Delete ${e.name}`}><Icon name="delete" size={18} /></button>}
            </div></td>
          </tr>)}</tbody>
        </table></TableWrap>}
      {d && <Pagination page={d.page} pages={d.pages} total={d.total} onPage={setPage} label="people" />}
    </Card>

    {modal?.kind === "add" && <EmployeeForm onClose={() => setModal(null)} onSaved={uid => { setModal(null); reload(); router.push(`/admin/employees/${uid}`); }} />}
    {modal?.kind === "edit" && <EmployeeForm employee={modal.e} onClose={() => setModal(null)} onSaved={() => { setModal(null); reload(); }} />}
  </div>;
}
