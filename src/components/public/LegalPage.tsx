import { PublicShell } from "@/components/public/PublicShell";

/** Layout for the legal pages. The texts are a starting template: have them reviewed before going live. */
export function LegalPage({ title, updated, sections }: { title: string; updated: string; sections: [string, React.ReactNode][] }) {
  return <PublicShell>
    <article className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
      <h1 className="text-3xl font-bold tracking-tight">{title}</h1>
      <p className="mt-2 text-sm text-subtle">Last updated {updated}</p>
      <div className="mt-8 space-y-8">{sections.map(([h, body], i) => <section key={h}>
        <h2 className="text-lg font-semibold">{i + 1}. {h}</h2>
        <div className="mt-2 space-y-2 text-sm leading-relaxed text-muted">{body}</div>
      </section>)}</div>
    </article>
  </PublicShell>;
}
export const supportContact = () => process.env.NEXT_PUBLIC_SUPPORT_EMAIL || "the support contact shown on our website";
