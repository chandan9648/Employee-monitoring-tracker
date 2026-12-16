import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Employee Monitoring | CRM",
  description: "CRM employee activity and attendance monitoring"
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
