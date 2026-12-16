import "server-only";
import { NextRequest } from "next/server";
import { adminAuth } from "@/lib/firebase/admin";

export type UserContext = {
  uid: string;
  employeeId: string;
  organizationId: string;
  role: string;
};

export async function requireUser(request: NextRequest): Promise<UserContext> {
  const header = request.headers.get("authorization") || "";
  if (!header.startsWith("Bearer ")) throw new Error("UNAUTHORIZED");
  const token = header.slice(7);
  const decoded = await adminAuth.verifyIdToken(token);
  const organizationId = String(decoded.organizationId || "");
  if (!organizationId) throw new Error("FORBIDDEN");
  return {
    uid: decoded.uid,
    employeeId: String(decoded.employeeId || decoded.uid),
    organizationId,
    role: String(decoded.role || "employee")
  };
}

export function requireAdmin(user: UserContext) {
  if (!["admin", "hr"].includes(user.role)) throw new Error("FORBIDDEN");
}
