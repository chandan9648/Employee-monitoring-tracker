"use client";
import { useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { Alert, Card, ErrorBox, PageHeader, Pill, roleTone } from "@/components/ui/ui";
import { PageSkeleton, confirmDialog, toast } from "@/components/ui/feedback";
import { PERMISSIONS, PERMISSION_GROUPS, type Permission } from "@/lib/admin/permissions";
import { api, useApi } from "@/lib/useApi";

type RoleRow = { role: string; permissions: Permission[]; defaults: Permission[]; customized: boolean; editable: boolean; members: number };
type Resp = { myRole: string; grantable: Permission[]; roles: RoleRow[] };
const ROLE_INFO: Record<string, string> = {
  super_admin: "Full control, including roles and permissions of admins.",
  admin: "Runs the admin console. Permissions are set by a Super Admin.",
  hr: "HR operations: attendance, leave, employees. Permissions set by Admin or Super Admin.",
  manager: "Uses the employee panel; no admin-console access.",
  employee: "Uses the employee panel for their own data only."
};

export default function RolesPermissions() {
  const r = useApi<Resp>("/api/admin/roles");
  const [draft, setDraft] = useState<Record<string, Permission[]>>({});
  const [busy, setBusy] = useState("");
  if (!r.data) return r.error ? <ErrorBox {...r.error} /> : <PageSkeleton cards={5} />;
  const grantable = new Set(r.data.grantable);
  const current = (x: RoleRow) => draft[x.role] ?? x.permissions;
  const dirty = (x: RoleRow) => !!draft[x.role] && [...draft[x.role]].sort().join() !== [...x.permissions].sort().join();

  function toggle(x: RoleRow, p: Permission) {
    const cur = current(x);
    setDraft(d => ({ ...d, [x.role]: cur.includes(p) ? cur.filter(v => v !== p) : [...cur, p] }));
  }
  async function save(x: RoleRow, reset = false) {
    if (reset && !(await confirmDialog({ title: `Reset ${x.role.replace("_", " ")} to defaults?`, body: "Custom permissions for this role are removed. Members are signed out and get the defaults on their next sign-in.", confirmLabel: "Reset" }))) return;
    setBusy(x.role);
    try {
      await api.patch(`/api/admin/roles${reset ? "?reset=1" : ""}`, { role: x.role, permissions: reset ? x.defaults : current(x) });
      toast.success("Permissions saved", `${x.members} ${x.role.replace("_", " ")} account${x.members === 1 ? "" : "s"} updated`);
      setDraft(d => { const n = { ...d }; delete n[x.role]; return n; }); void r.reload();
    } catch (e) { toast.error("Couldn’t save", e instanceof Error ? e.message : undefined); }
    finally { setBusy(""); }
  }

  const adminRoles = r.data.roles.filter(x => ["super_admin", "admin", "hr"].includes(x.role));
  return <div className="space-y-6">
    <PageHeader title="Roles & Permissions" subtitle="What each role can see and do. Checked on the server for every request." />
    <Alert tone="blue">You are <b>{r.data.myRole.replace("_", " ")}</b>. You can only edit roles below your own, and only grant permissions you have yourself. Nobody can raise their own access. Every change is audit-logged.</Alert>
    <div className="grid gap-3 md:grid-cols-5">{r.data.roles.map(x => <div key={x.role} className="card p-4">
      <div className="flex items-center justify-between"><Pill tone={roleTone(x.role)}>{x.role.replace("_", " ")}</Pill><span className="text-xs text-subtle">{x.members} account{x.members === 1 ? "" : "s"}</span></div>
      <p className="mt-2 text-xs text-muted">{ROLE_INFO[x.role]}</p>
      {x.customized && <p className="mt-1 text-[11px] font-medium text-violet-600 dark:text-violet-400">Customised</p>}
    </div>)}</div>

    <Card bodyClass="p-0" title="Permission matrix" icon="admin_panel_settings">
      <div className="overflow-x-auto"><table className="table">
        <thead><tr><th>Permission</th>{adminRoles.map(x => <th key={x.role} className="text-center"><Pill tone={roleTone(x.role)}>{x.role.replace("_", " ")}</Pill>{!x.editable && <p className="mt-1 text-[10px] font-normal text-subtle">read-only</p>}</th>)}</tr></thead>
        <tbody>{PERMISSION_GROUPS.map(([group, perms]) => [
          <tr key={group}><td colSpan={adminRoles.length + 1} className="bg-surface-2 text-xs font-semibold uppercase tracking-wide text-subtle">{group}</td></tr>,
          ...perms.map(p => <tr key={p}><td><span className="text-sm">{PERMISSIONS[p]}</span><span className="ml-2 font-mono text-[11px] text-subtle">{p}</span></td>
            {adminRoles.map(x => { const on = current(x).includes(p); const can = x.editable && (grantable.has(p) || (on && x.permissions.includes(p)));
              return <td key={x.role} className="text-center"><input type="checkbox" aria-label={`${x.role} ${p}`} checked={on} disabled={!can || (!on && !grantable.has(p))} onChange={() => toggle(x, p)} className="h-4 w-4 accent-[var(--color-brand)]" /></td>; })}
          </tr>)
        ])}</tbody>
        <tfoot><tr><td />{adminRoles.map(x => <td key={x.role} className="text-center">{x.editable && <div className="flex flex-col items-center gap-1 py-2">
          <button className="btn btn-primary btn-sm" disabled={!dirty(x) || busy === x.role} onClick={() => void save(x)}><Icon name="save" size={16} />{busy === x.role ? "Saving…" : "Save"}</button>
          {x.customized && <button className="btn btn-ghost btn-sm" disabled={busy === x.role} onClick={() => void save(x, true)}>Reset to defaults</button>}
        </div>}</td>)}</tr></tfoot>
      </table></div>
      <p className="border-t border-line px-4 py-3 text-xs text-subtle">Managers and employees never get admin-console access; their own-data access is fixed by the employee panel. Change someone’s role from their profile in Employee Management.</p>
    </Card>
  </div>;
}
