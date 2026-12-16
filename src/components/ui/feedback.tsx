"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Icon } from "@/components/ui/Icon";

// ---------- toasts ----------
type ToastTone = "success" | "error" | "info" | "warning";
type Toast = { id: number; tone: ToastTone; title: string; body?: string };
let toasts: Toast[] = [];
let nextId = 1;
const toastListeners = new Set<() => void>();
const emit = () => toastListeners.forEach(l => l());
function push(tone: ToastTone, title: string, body?: string, ms = 4500) {
  const id = nextId++;
  toasts = [...toasts.slice(-3), { id, tone, title, body }];
  emit();
  setTimeout(() => dismiss(id), ms);
}
function dismiss(id: number) { toasts = toasts.filter(t => t.id !== id); emit(); }

export const toast = {
  success: (title: string, body?: string) => push("success", title, body),
  error: (title: string, body?: string) => push("error", title, body, 7000),
  info: (title: string, body?: string) => push("info", title, body),
  warning: (title: string, body?: string) => push("warning", title, body, 9000)
};

const TOAST_STYLE: Record<ToastTone, [string, string]> = {
  success: ["check_circle", "text-emerald-500"], error: ["error", "text-rose-500"], info: ["info", "text-blue-500"], warning: ["warning", "text-amber-500"]
};

export function Toaster() {
  const list = useSyncExternalStore(l => { toastListeners.add(l); return () => { toastListeners.delete(l); }; }, () => toasts, () => toasts);
  return <div aria-live="polite" className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-[min(380px,calc(100vw-2rem))] flex-col gap-2">
    {list.map(t => <div key={t.id} role={t.tone === "error" ? "alert" : "status"} className="card pointer-events-auto flex animate-[toast-in_.2s_ease-out] items-start gap-3 p-3.5 shadow-lg">
      <Icon name={TOAST_STYLE[t.tone][0]} size={22} filled className={TOAST_STYLE[t.tone][1]} />
      <div className="min-w-0 flex-1"><p className="text-sm font-medium">{t.title}</p>{t.body && <p className="mt-0.5 text-xs text-muted">{t.body}</p>}</div>
      <button onClick={() => dismiss(t.id)} className="text-subtle hover:text-fg" aria-label="Dismiss"><Icon name="close" size={18} /></button>
    </div>)}
  </div>;
}

// ---------- confirm dialog ----------
type ConfirmReq = { title: string; body?: string; confirmLabel?: string; tone?: "danger" | "primary"; resolve: (ok: boolean) => void };
let pending: ConfirmReq | null = null;
const confirmListeners = new Set<() => void>();

/** Promise-based confirmation dialog: `if (await confirmDialog({ title: "Cancel leave?" })) …` */
export function confirmDialog(opts: Omit<ConfirmReq, "resolve">) {
  return new Promise<boolean>(resolve => { pending = { ...opts, resolve }; confirmListeners.forEach(l => l()); });
}

export function ConfirmHost() {
  const req = useSyncExternalStore(l => { confirmListeners.add(l); return () => { confirmListeners.delete(l); }; }, () => pending, () => null);
  const close = (ok: boolean) => { req?.resolve(ok); pending = null; confirmListeners.forEach(l => l()); };
  useEffect(() => {
    if (!req) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(false); };
    window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey);
  });
  if (!req) return null;
  return <div className="fixed inset-0 z-[70] grid place-items-center bg-slate-950/50 p-4 backdrop-blur-sm" onClick={() => close(false)}>
    <div role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" className="card w-full max-w-sm p-6" onClick={e => e.stopPropagation()}>
      <div className={`mb-4 grid h-11 w-11 place-items-center rounded-full ${req.tone === "danger" ? "bg-rose-500/10 text-rose-600 dark:text-rose-400" : "bg-brand-soft text-brand-fg"}`}>
        <Icon name={req.tone === "danger" ? "warning" : "help"} size={24} />
      </div>
      <h2 id="confirm-title" className="text-lg font-semibold">{req.title}</h2>
      {req.body && <p className="mt-1.5 text-sm text-muted">{req.body}</p>}
      <div className="mt-6 flex justify-end gap-2">
        <button onClick={() => close(false)} className="btn btn-outline">Cancel</button>
        <button autoFocus onClick={() => close(true)} className={`btn ${req.tone === "danger" ? "btn-danger" : "btn-primary"}`}>{req.confirmLabel || "Confirm"}</button>
      </div>
    </div>
  </div>;
}

// ---------- skeletons ----------
export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse rounded-lg bg-surface-2 ${className}`} />;
}
export function PageSkeleton({ cards = 4 }: { cards?: number }) {
  return <div className="space-y-6" aria-busy="true" aria-label="Loading">
    <Skeleton className="h-8 w-64" />
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{Array.from({ length: cards }, (_, i) => <div key={i} className="card space-y-3 p-5"><Skeleton className="h-4 w-24" /><Skeleton className="h-7 w-32" /><Skeleton className="h-3 w-40" /></div>)}</div>
    <div className="card space-y-3 p-5"><Skeleton className="h-4 w-40" /><Skeleton className="h-56 w-full" /></div>
  </div>;
}

/** Fades content in on mount (respecting reduced-motion via CSS). */
export function FadeIn({ children }: { children: React.ReactNode }) {
  const [on, setOn] = useState(false);
  useEffect(() => { const t = requestAnimationFrame(() => setOn(true)); return () => cancelAnimationFrame(t); }, []);
  return <div className={`transition-opacity duration-300 motion-reduce:transition-none ${on ? "opacity-100" : "opacity-0"}`}>{children}</div>;
}
