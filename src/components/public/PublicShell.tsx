"use client";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { ThemeToggle } from "@/components/ui/ui";
import { SmoothScroll } from "@/components/public/SmoothScroll";

const NAV: [string, string][] = [["/features", "Features"], ["/pricing", "Pricing"]];

export function BrandLink() {
  return <Link href="/" className="flex items-center gap-2.5">
    <span className="grid h-9 w-9 place-items-center overflow-hidden rounded-xl bg-white p-0.5 ring-1 ring-line"><Image src="/logo-mark.png" alt="" width={64} height={64} className="h-full w-full object-contain" /></span>
    <span className="font-semibold">Work <span className="text-accent-fg">Pulse</span> Analyzer</span>
  </Link>;
}

/** Header and footer of the public website (landing, features, pricing, legal, signup). */
export function PublicShell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  return <SmoothScroll><div className="flex min-h-screen flex-col">
    <header className="sticky top-0 z-30 border-b border-line bg-bg/85 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <BrandLink />
        <nav className="hidden items-center gap-1 md:flex">
          {NAV.map(([href, label]) => <Link key={href} href={href} className={`rounded-md px-3 py-2 text-sm font-medium hover:bg-surface-2 ${path === href ? "text-brand-fg" : "text-muted"}`}>{label}</Link>)}
        </nav>
        <div className="hidden items-center gap-2 md:flex">
          <ThemeToggle />
          <Link href="/login" className="btn btn-ghost">Sign in</Link>
          <Link href="/signup" className="btn btn-accent">Get started</Link>
        </div>
        <button className="btn btn-ghost md:hidden" onClick={() => setOpen(o => !o)} aria-label="Menu" aria-expanded={open}><Icon name={open ? "close" : "menu"} /></button>
      </div>
      {open && <div className="space-y-1 border-t border-line px-4 py-3 md:hidden">
        {NAV.map(([href, label]) => <Link key={href} href={href} className="block rounded-md px-3 py-2 text-sm hover:bg-surface-2" onClick={() => setOpen(false)}>{label}</Link>)}
        <Link href="/login" className="block rounded-md px-3 py-2 text-sm hover:bg-surface-2">Sign in</Link>
        <Link href="/signup" className="btn btn-accent mt-2 w-full">Get started</Link>
        <div className="pt-2"><ThemeToggle /></div>
      </div>}
    </header>
    <main className="flex-1">{children}</main>
    <footer className="border-t border-line">
      <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-8 text-sm text-muted sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <p>© {new Date().getFullYear()} Work Pulse Analyzer</p>
        <nav className="flex flex-wrap gap-4">
          <Link href="/features" className="hover:text-fg">Features</Link><Link href="/pricing" className="hover:text-fg">Pricing</Link>
          <Link href="/terms" className="hover:text-fg">Terms &amp; Conditions</Link><Link href="/privacy" className="hover:text-fg">Privacy Policy</Link>
        </nav>
      </div>
    </footer>
  </div></SmoothScroll>;
}
