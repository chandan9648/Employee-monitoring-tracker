// Organization signup validation shared by the browser form and the API (no Node-only imports).
import { z } from "zod";

/** Legal-form words that don't make two company names different ("Acme Pvt Ltd" = "ACME Private Limited"). */
const LEGAL_SUFFIXES = ["private limited", "pvt ltd", "pvt. ltd.", "pvt ltd.", "pvt", "limited", "ltd", "llp", "llc", "inc", "incorporated", "corp", "corporation", "co", "company", "plc", "gmbh"];

/**
 * Canonical form of an organization name for duplicate checks only (never an ID): case, accents, punctuation,
 * spacing and trailing legal-form words are ignored.
 */
export function normalizeOrgName(name: string) {
  let s = name.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
  for (let changed = true; changed;) {
    changed = false;
    for (const suffix of LEGAL_SUFFIXES) {
      const w = suffix.replace(/[^a-z0-9]+/g, " ").trim();
      if (s.endsWith(` ${w}`) && s.length > w.length + 1) { s = s.slice(0, -w.length - 1).trim(); changed = true; }
    }
  }
  return s.replace(/\s+/g, "");
}

/** Password policy for organization owners: 8+ chars with upper, lower, digit and symbol, not containing the email name. */
export function passwordProblems(password: string, email = "") {
  const out: string[] = [];
  if (password.length < 8) out.push("at least 8 characters");
  if (password.length > 100) out.push("at most 100 characters");
  if (!/[a-z]/.test(password)) out.push("a lowercase letter");
  if (!/[A-Z]/.test(password)) out.push("an uppercase letter");
  if (!/\d/.test(password)) out.push("a digit");
  if (!/[^A-Za-z0-9]/.test(password)) out.push("a symbol");
  const local = email.split("@")[0]?.toLowerCase();
  if (local && local.length >= 4 && password.toLowerCase().includes(local)) out.push("no part of your email address");
  return out;
}

const text = (max: number) => z.string().trim().max(max);
/** Mobile number: exactly 10 digits, nothing else. */
const phone = z.string().trim().regex(/^\d{10}$/, "Enter a 10-digit mobile number");
export const COMPANY_SIZES = ["1-10", "11-50", "51-200", "201-500", "500+"] as const;

export const signupSchema = z.object({
  organizationName: text(120).min(2, "Organization name is required"),
  fullName: text(80).min(2, "Full name is required"),
  email: z.string().trim().toLowerCase().email("Enter a valid email address").max(120),
  mobileNumber: phone,
  password: z.string().max(100),
  confirmPassword: z.string().max(100),
  acceptTerms: z.literal(true, { errorMap: () => ({ message: "You must accept the Terms and Privacy Policy" }) }),
  website: z.union([z.literal(""), z.string().trim().url("Enter a full website URL (https://…)").max(160)]).default(""),
  industry: text(80).default(""),
  address: text(300).default(""),
  companySize: z.union([z.literal(""), z.enum(COMPANY_SIZES)]).default("")
}).superRefine((v, ctx) => {
  const problems = passwordProblems(v.password, v.email);
  if (problems.length) ctx.addIssue({ code: "custom", path: ["password"], message: `Password needs ${problems.join(", ")}` });
  if (v.password !== v.confirmPassword) ctx.addIssue({ code: "custom", path: ["confirmPassword"], message: "Passwords do not match" });
  if (!normalizeOrgName(v.organizationName)) ctx.addIssue({ code: "custom", path: ["organizationName"], message: "Organization name must contain letters or digits" });
});
export type SignupInput = z.infer<typeof signupSchema>;

