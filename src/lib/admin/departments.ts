import "server-only";
import { db } from "@/lib/firebase/admin";
import { toMs } from "@/lib/monitoring/members";

/** Departments of the organization (departments collection), sorted by name. */
export async function listDepartments(org: string) {
  const snap = await db.collection("departments").where("organizationId", "==", org).get();
  return snap.docs.map(d => { const x = d.data(); return { id: d.id, name: x.name as string, description: (x.description || "") as string, headUid: (x.headUid || null) as string | null, designations: (x.designations || []) as string[], createdAt: toMs(x.createdAt) }; })
    .sort((a, b) => a.name.localeCompare(b.name));
}

