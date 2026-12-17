"use client";
import { FormEvent, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { sendEmailVerification, signInWithEmailAndPassword } from "firebase/auth";
import { auth, firebaseConfigured } from "@/lib/firebase/client";
import { PublicShell } from "@/components/public/PublicShell";
import { Icon } from "@/components/ui/Icon";
import { Alert } from "@/components/ui/ui";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { COMPANY_SIZES, passwordProblems, signupSchema } from "@/lib/organization/validation";

type Form = {
  organizationName: string; fullName: string; email: string; mobileNumber: string; password: string; confirmPassword: string;
  acceptTerms: boolean; website: string; industry: string; address: string; companySize: string;
};
const EMPTY: Form = { organizationName: "", fullName: "", email: "", mobileNumber: "", password: "", confirmPassword: "", acceptTerms: false, website: "", industry: "", address: "", companySize: "" };

/**
 * Organization registration. The server creates the organization and makes this person its Super Admin; then we
 * sign in, send the verification email and continue to onboarding (plan activation).
 */
export default function Signup() {
  const router = useRouter();
  const [f, setF] = useState<Form>(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [more, setMore] = useState(false);
  // The mobile number keeps digits only, at most 10.
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF(p => ({ ...p, [k]: e.target.type === "checkbox" ? (e.target as HTMLInputElement).checked : k === "mobileNumber" ? e.target.value.replace(/\D/g, "").slice(0, 10) : e.target.value }));
  const pwHints = useMemo(() => (f.password ? passwordProblems(f.password, f.email) : []), [f.password, f.email]);

  async function submit(e: FormEvent) {
    e.preventDefault(); setError("");
    const parsed = signupSchema.safeParse(f);
    if (!parsed.success) {
      const fe = parsed.error.flatten().fieldErrors as Record<string, string[] | undefined>;
      setErrors(Object.fromEntries(Object.entries(fe).map(([k, v]) => [k, v?.[0] || ""])));
      return;
    }
    setErrors({}); setBusy(true);
    try {
      const res = await fetch("/api/organizations/signup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(parsed.data) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (body.fields) setErrors(Object.fromEntries(Object.entries(body.fields as Record<string, string[]>).map(([k, v]) => [k, v?.[0] || ""])));
        throw new Error(body.error || "Registration failed. Try again.");
      }
      const cred = await signInWithEmailAndPassword(auth, parsed.data.email, parsed.data.password);
      await sendEmailVerification(cred.user, { url: `${window.location.origin}/admin/onboarding` }).catch(() => {});
      router.replace("/admin/onboarding");
    } catch (err) { setError((err as Error).message); setBusy(false); }
  }

  const field = (k: keyof Form, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => <div>
    <label className="label" htmlFor={`su-${k}`}>{label}</label>
    {props.type === "password"
      ? <PasswordInput id={`su-${k}`} value={f[k] as string} onChange={set(k)} aria-invalid={!!errors[k]} {...{ ...props, type: undefined }} />
      : <input id={`su-${k}`} className="input" value={f[k] as string} onChange={set(k)} aria-invalid={!!errors[k]} {...props} />}
    {errors[k] && <p className="mt-1 text-xs text-rose-600">{errors[k]}</p>}
  </div>;

  return <PublicShell>
    <div className="mx-auto max-w-xl px-4 py-12">
      <h1 className="text-2xl font-semibold tracking-tight">Register your organization</h1>
      <p className="mt-1 text-sm text-muted">You’ll be the organization’s Super Admin. Next you’ll verify your email and choose a plan; then invite HR, managers and employees.</p>
      {!firebaseConfigured ? <div className="mt-6"><Alert>Firebase isn’t configured on this site yet.</Alert></div> :
      <form onSubmit={submit} noValidate className="card mt-6 space-y-4 p-6">
        {field("organizationName", "Organization / company name *", { autoComplete: "organization", required: true })}
        {field("fullName", "Your full name *", { autoComplete: "name", required: true })}
        <div className="grid gap-4 sm:grid-cols-2">
          {field("email", "Official email *", { type: "email", autoComplete: "email", required: true })}
          {field("mobileNumber", "Mobile number *", { type: "tel", inputMode: "numeric", autoComplete: "tel-national", maxLength: 10, pattern: "\\d{10}", required: true })}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {field("password", "Password *", { type: "password", autoComplete: "new-password", required: true })}
          {field("confirmPassword", "Confirm password *", { type: "password", autoComplete: "new-password", required: true })}
        </div>
        {f.password && pwHints.length > 0 && <p className="text-xs text-muted">Password still needs: {pwHints.join(", ")}.</p>}

        <button type="button" className="flex items-center gap-1 text-sm font-medium text-brand-fg" onClick={() => setMore(m => !m)} aria-expanded={more}>
          <Icon name={more ? "expand_less" : "expand_more"} size={18} />Company details (optional)</button>
        {more && <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            {field("website", "Company website", { type: "url", placeholder: "https://example.com" })}
            {field("industry", "Industry", { placeholder: "e.g. IT services" })}
          </div>
          <div><label className="label" htmlFor="su-size">Company size</label>
            <select id="su-size" className="input" value={f.companySize} onChange={set("companySize")}><option value="">—</option>{COMPANY_SIZES.map(s => <option key={s} value={s}>{s} people</option>)}</select></div>
          {field("address", "Company address")}
        </div>}

        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-0.5" checked={f.acceptTerms} onChange={set("acceptTerms")} />
          <span>I agree to the <Link href="/terms" target="_blank" className="text-brand-fg hover:underline">Terms and Conditions</Link> and the <Link href="/privacy" target="_blank" className="text-brand-fg hover:underline">Privacy Policy</Link>, and I’m authorized to register this organization.</span>
        </label>
        {errors.acceptTerms && <p className="-mt-2 text-xs text-rose-600">{errors.acceptTerms}</p>}
        {error && <Alert tone="rose">{error}</Alert>}
        <button className="btn btn-accent w-full !py-2.5" disabled={busy}>{busy ? <><Icon name="progress_activity" size={18} className="animate-spin" />Creating your workspace…</> : "Create organization"}</button>
        <p className="text-center text-sm text-muted">Already registered? <Link href="/login" className="text-brand-fg hover:underline">Sign in</Link></p>
      </form>}
    </div>
  </PublicShell>;
}
