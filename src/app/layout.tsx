import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

// Google Font, self-hosted by Next.js at build time (no runtime request to Google).
const inter = Inter({ subsets: ["latin"], display: "swap", variable: "--font-inter" });

export const metadata: Metadata = {
  title: "Work Pulse Analyzer | Employee Monitoring",
  description: "CRM employee activity and attendance monitoring"
};

// Applies the saved (or OS) theme before first paint so the page never flashes the wrong theme.
const themeInit = `try{var t=localStorage.getItem("theme");if(t!=="light"&&t!=="dark")t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";document.documentElement.dataset.theme=t}catch(e){document.documentElement.dataset.theme="dark"}`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" className={inter.variable} suppressHydrationWarning>
    <head>
      <script dangerouslySetInnerHTML={{ __html: themeInit }} />
      {/* Google Material Symbols icon font, used by <Icon />. display=block hides icon names until the font loads;
          this is the root layout, so it applies to every page. */}
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
      {/* eslint-disable-next-line @next/next/google-font-display, @next/next/no-page-custom-font */}
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Material+Symbols+Rounded:opsz,wght,FILL,GRAD@20..48,100..700,0..1,-50..200&display=block" />
    </head>
    <body>{children}</body>
  </html>;
}
