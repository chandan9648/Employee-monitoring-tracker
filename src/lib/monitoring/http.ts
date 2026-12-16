import { NextResponse } from "next/server";

export function errorResponse(error: unknown) {
  const message = error instanceof Error ? error.message : "INTERNAL_ERROR";
  // Firestore reports a missing composite index as FAILED_PRECONDITION with a one-click create link.
  const indexUrl = message.match(/https:\/\/console\.firebase\.google\.com\S+/)?.[0];
  if (indexUrl && message.includes("index")) {
    console.error(error);
    return NextResponse.json({ error: "A Firestore index is missing. Create it from the link, wait 1–2 minutes, then reload.", indexUrl }, { status: 503 });
  }
  const status = message === "UNAUTHORIZED" ? 401 :
    message === "FORBIDDEN" ? 403 :
    message === "NOT_FOUND" ? 404 :
    message.includes("Invalid") ? 400 : 500;
  // Log unexpected failures server-side.
  if (status === 500) console.error(error);
  return NextResponse.json({ error: status === 500 ? "Request failed" : message }, { status });
}
