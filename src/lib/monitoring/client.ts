import { auth } from "@/lib/firebase/client";

/** Error carrying the Firestore "create index" link when the server reports a missing index. */
export class ApiError extends Error {
  constructor(message: string, public indexUrl?: string) { super(message); }
}

export async function monitoringFetch(path: string, body?: unknown, method = "POST") {
  const user = auth.currentUser;
  if (!user) throw new Error("Please sign in first.");
  const token = await user.getIdToken();
  const response = await fetch(path, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  const data = await response.json();
  if (!response.ok) throw new ApiError(data.error || "Request failed", data.indexUrl);
  return data;
}
