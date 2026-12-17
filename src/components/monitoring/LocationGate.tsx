"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { signOut } from "firebase/auth";
import { auth } from "@/lib/firebase/client";
import { monitoringFetch } from "@/lib/monitoring/client";
import { restartTracker, useTracker } from "@/lib/monitoring/tracker-store";
import { Icon } from "@/components/ui/Icon";
import { confirmDialog } from "@/components/ui/feedback";

type Step = "intro" | "permission" | "locating" | "checking" | "starting" | "verified" | "outside_radius" | "low_accuracy" | "denied" | "unavailable" | "timeout" | "unsupported" | "error";
type Result = { distanceMeters: number; accuracyMeters: number; radiusMeters: number; maxAccuracyMeters: number };

const STEPS: { key: string; label: string }[] = [
  { key: "permission", label: "Location permission" },
  { key: "locating", label: "Reading GPS position" },
  { key: "checking", label: "Checking office radius" },
  { key: "starting", label: "Starting your work session" }
];
const ORDER: Record<string, number> = { permission: 0, locating: 1, checking: 2, starting: 3, verified: 4 };

const MESSAGES: Partial<Record<Step, { icon: string; title: string; body: string; tone: "rose" | "amber" }>> = {
  outside_radius: { icon: "wrong_location", tone: "rose", title: "You are outside the office area", body: "Office login is only allowed inside the office radius. Move closer to the office (or step out of the basement / lift) and retry." },
  low_accuracy: { icon: "gps_not_fixed", tone: "amber", title: "GPS signal is too weak", body: "Your location isn’t precise enough yet. Turn on precise location / GPS, move near a window or outdoors for a moment, then retry." },
  denied: { icon: "location_disabled", tone: "rose", title: "Location permission was blocked", body: "Allow location for this site: tap the lock icon next to the address bar → Site settings → Location → Allow. Then press Retry." },
  unavailable: { icon: "location_off", tone: "amber", title: "Location is unavailable", body: "Your device couldn’t determine a position. Turn on Location / GPS in your device settings, then retry." },
  timeout: { icon: "timer_off", tone: "amber", title: "Location took too long", body: "No GPS fix in time. Check that Location is on and retry." },
  unsupported: { icon: "location_off", tone: "rose", title: "This browser can’t share location", body: "Open the app in an up-to-date Chrome, Edge, Safari or Firefox over HTTPS." },
  error: { icon: "error", tone: "rose", title: "Verification failed", body: "" }
};

/**
 * Office GPS check shown when the server requires it before a work session can start (status "location").
 * Reads ONE position with the browser Geolocation API, sends it to the server, which computes the distance and
 * decides. No continuous or background tracking; nothing is read until the employee is on this screen.
 */
export function LocationGate() {
  const t = useTracker();
  if (t.status !== "location") return null;
  return <Gate />;
}

function Gate() {
  const router = useRouter();
  const [step, setStep] = useState<Step>("intro");
  const [result, setResult] = useState<Result | null>(null);
  const [message, setMessage] = useState("");
  const busy = useRef(false);

  const verify = useCallback(() => {
    if (busy.current) return;
    if (!("geolocation" in navigator) || !window.isSecureContext) { setStep("unsupported"); return; }
    busy.current = true; setMessage(""); setResult(null); setStep("permission");
    // The first callback fires once permission is granted and a fix arrives; show "locating" while waiting.
    const locating = setTimeout(() => setStep(s => (s === "permission" ? "locating" : s)), 600);
    navigator.geolocation.getCurrentPosition(async pos => {
      clearTimeout(locating);
      setStep("checking");
      try {
        const r = await monitoringFetch("/api/employee/location", { latitude: pos.coords.latitude, longitude: pos.coords.longitude, accuracy: pos.coords.accuracy });
        if (r.status === "not_required") { setStep("starting"); restartTracker(); return; }
        setResult({ distanceMeters: r.distanceMeters, accuracyMeters: r.accuracyMeters, radiusMeters: r.radiusMeters, maxAccuracyMeters: r.maxAccuracyMeters });
        if (r.status === "verified") { setStep("verified"); setTimeout(() => { setStep("starting"); restartTracker(); }, 900); }
        else setStep(r.status as Step);
      } catch (e) { setMessage(e instanceof Error ? e.message : "Couldn’t reach the server."); setStep("error"); }
      finally { busy.current = false; }
    }, err => {
      clearTimeout(locating); busy.current = false;
      setStep(err.code === err.PERMISSION_DENIED ? "denied" : err.code === err.TIMEOUT ? "timeout" : "unavailable");
    }, { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 });
  }, []);

  // If location is already allowed for this site, verify straight away; otherwise explain first, then ask.
  useEffect(() => {
    let cancelled = false;
    navigator.permissions?.query({ name: "geolocation" }).then(p => { if (!cancelled && p.state === "granted") verify(); }).catch(() => {});
    return () => { cancelled = true; };
  }, [verify]);

  async function leave() {
    if (!(await confirmDialog({ title: "Sign out?", body: "Your work session won’t start. You’ll need to sign in again and verify your location to begin work.", confirmLabel: "Sign out", tone: "danger" }))) return;
    await signOut(auth).catch(() => {}); router.replace("/login");
  }

  const inProgress = step in ORDER && step !== "verified";
  const failed = MESSAGES[step];
  const idx = ORDER[step] ?? -1;

  return <div className="fixed inset-0 z-[60] overflow-y-auto bg-bg/95 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="gps-title">
    <div className="flex min-h-full items-center justify-center p-4">
      <div className="card w-full max-w-md p-6 sm:p-7">
        <div className="flex items-center gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-xl bg-white p-0.5 ring-1 ring-line"><Image src="/logo-mark.png" alt="" width={44} height={44} className="h-full w-full object-contain" /></span>
          <div className="min-w-0"><h1 id="gps-title" className="text-lg font-semibold tracking-tight">Office location verification</h1><p className="text-xs text-subtle">Required by your company to start work</p></div>
        </div>

        {/* Status */}
        <div className="mt-6 flex flex-col items-center text-center" aria-live="polite">
          <span className={`grid h-16 w-16 place-items-center rounded-full ${step === "verified" || step === "starting" ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400" : failed ? (failed.tone === "rose" ? "bg-rose-500/15 text-rose-600 dark:text-rose-400" : "bg-amber-500/15 text-amber-600 dark:text-amber-400") : "bg-brand-soft text-brand-fg"}`}>
            <Icon name={step === "verified" || step === "starting" ? "where_to_vote" : failed ? failed.icon : inProgress ? "my_location" : "location_on"} size={32} className={inProgress && step !== "starting" ? "animate-pulse" : ""} />
          </span>
          <p className="mt-3 font-semibold">{step === "intro" ? "Confirm you are at the office" : step === "verified" ? "Location verified" : step === "starting" ? "Verified — starting your session…" : failed ? failed.title : "Verifying your location…"}</p>
          <p className="mt-1 text-sm text-muted">{step === "intro" ? "We check your location once, now, to confirm you’re inside the office area before your work session and attendance start." : failed ? (message || failed.body) : step === "verified" || step === "starting" ? "You’re inside the office area." : "Keep this screen open for a few seconds."}</p>
        </div>

        {/* Progress */}
        {(inProgress || step === "verified") && <ol className="mt-5 space-y-2">{STEPS.map((s, i) => {
          const done = idx > i, now = idx === i;
          return <li key={s.key} className="flex items-center gap-2.5 text-sm">
            <span className={`grid h-6 w-6 place-items-center rounded-full text-xs ${done ? "bg-emerald-500 text-white" : now ? "bg-brand text-white" : "bg-surface-2 text-subtle"}`}>
              {done ? <Icon name="check" size={14} /> : now ? <Icon name="progress_activity" size={14} className="animate-spin" /> : i + 1}
            </span>
            <span className={done || now ? "text-fg" : "text-subtle"}>{s.label}</span>
          </li>;
        })}</ol>}

        {/* Measurements (computed by the server) */}
        {result && <dl className="mt-5 grid grid-cols-2 gap-3">
          <div className="rounded-xl border border-line p-3"><dt className="text-xs text-subtle">Distance from office</dt>
            <dd className={`mt-0.5 text-lg font-semibold ${result.distanceMeters > result.radiusMeters ? "text-rose-600 dark:text-rose-400" : "text-emerald-600 dark:text-emerald-400"}`}>{fmtM(result.distanceMeters)}</dd>
            <dd className="text-[11px] text-subtle">allowed: {fmtM(result.radiusMeters)}</dd></div>
          <div className="rounded-xl border border-line p-3"><dt className="text-xs text-subtle">GPS accuracy</dt>
            <dd className={`mt-0.5 text-lg font-semibold ${result.accuracyMeters > result.maxAccuracyMeters ? "text-amber-600 dark:text-amber-400" : "text-emerald-600 dark:text-emerald-400"}`}>±{fmtM(result.accuracyMeters)}</dd>
            <dd className="text-[11px] text-subtle">needed: ±{fmtM(result.maxAccuracyMeters)} or better</dd></div>
        </dl>}

        {/* Actions */}
        <div className="mt-6 space-y-2">
          {step === "intro" && <button className="btn btn-primary w-full" onClick={verify}><Icon name="my_location" size={18} />Verify my location</button>}
          {failed && <button className="btn btn-primary w-full" onClick={verify}><Icon name="refresh" size={18} />Retry location</button>}
          <button className="btn btn-ghost w-full" onClick={() => void leave()} disabled={inProgress && step !== "permission"}><Icon name="logout" size={18} />Sign out</button>
        </div>

        <p className="mt-5 flex gap-2 rounded-xl bg-surface-2 p-3 text-xs text-muted"><Icon name="privacy_tip" size={16} className="mt-0.5 shrink-0" />
          <span>Your position is read only when you verify (never in the background). The server stores the result, distance and accuracy — not your exact coordinates. Browser GPS is approximate.</span></p>
      </div>
    </div>
  </div>;
}

const fmtM = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(m >= 10_000 ? 0 : 1)} km` : `${Math.round(m)} m`);
