"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, monitoringFetch } from "@/lib/monitoring/client";

export type ApiErr = { message: string; indexUrl?: string };

/** GETs a JSON API route with the user's token; keeps the last good data while reloading. */
export function useApi<T>(url: string | null, opts: { refreshMs?: number; deps?: unknown[] } = {}) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiErr | null>(null);
  const [loading, setLoading] = useState(!!url);
  const seq = useRef(0);
  const load = useCallback(async () => {
    if (!url) return;
    const n = ++seq.current;
    setLoading(true);
    try {
      const r = await monitoringFetch(url, undefined, "GET");
      if (n === seq.current) { setData(r); setError(null); }
    } catch (e) {
      if (n === seq.current) setError({ message: e instanceof Error ? e.message : "Request failed", indexUrl: e instanceof ApiError ? e.indexUrl : undefined });
    } finally { if (n === seq.current) setLoading(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, ...(opts.deps || [])]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!opts.refreshMs) return;
    const t = setInterval(() => { if (document.visibilityState === "visible") void load(); }, opts.refreshMs);
    return () => clearInterval(t);
  }, [load, opts.refreshMs]);
  return { data, error, loading, reload: load, setData };
}

/** Calls a mutating API route; returns the JSON or throws an Error with the server's message. */
export const api = {
  post: (url: string, body: unknown) => monitoringFetch(url, body, "POST"),
  patch: (url: string, body: unknown) => monitoringFetch(url, body, "PATCH"),
  del: (url: string) => monitoringFetch(url, undefined, "DELETE")
};
