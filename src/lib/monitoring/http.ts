import { NextResponse } from "next/server";

export function errorResponse(error: unknown) {
  const message = error instanceof Error ? error.message : "INTERNAL_ERROR";
  const status = message === "UNAUTHORIZED" ? 401 :
    message === "FORBIDDEN" ? 403 :
    message.includes("Invalid") ? 400 : 500;
  return NextResponse.json({ error: status === 500 ? "Request failed" : message }, { status });
}
