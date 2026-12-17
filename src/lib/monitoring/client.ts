import { getToken } from "firebase/app-check";
import { appCheck, auth } from "@/lib/firebase/client";

/** Error carrying the Firestore "create index" link when the server reports a missing index. */
export class ApiError extends Error {
  constructor(message: string, public indexUrl?: string, public code?: string) { super(message); }
}

export async function monitoringFetch(path: string, body?: unknown, method = "POST") {
  const user = auth.currentUser;
  if (!user) throw new Error("Please sign in first.");
  const token = await user.getIdToken();
  const response = await fetch(path, {
    method,
    headers: await authHeaders(token),
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  const data = await response.json().catch(() => ({ error: `Request failed (${response.status})` }));
  if (!response.ok) {
    // The account is locked to other networks: AuthGate swaps the whole app for an explanation screen.
    if (data.code === "IP_NOT_ALLOWED" && typeof window !== "undefined") window.dispatchEvent(new CustomEvent(IP_BLOCKED_EVENT, { detail: { ip: data.ip || "", message: data.error || "" } }));
    throw new ApiError(data.error || "Request failed", data.indexUrl, data.code);
  }
  return data;
}

export const IP_BLOCKED_EVENT = "wpa:ip-blocked";

/** Authorization (and App Check, when enabled) headers for an API call. */
export async function authHeaders(idToken?: string): Promise<Record<string, string>> {
  const token = idToken || (await auth.currentUser?.getIdToken());
  if (!token) throw new Error("Please sign in first.");
  const h: Record<string, string> = { "Content-Type": "application/json", Authorization: `Bearer ${token}` };
  if (appCheck) { const t = await getToken(appCheck).catch(() => null); if (t) h["X-Firebase-AppCheck"] = t.token; }
  return h;
}
