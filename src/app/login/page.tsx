"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { SignIn } from "@/components/auth/SignIn";
import { hasHome, landingFor } from "@/components/auth/AuthGate";
import { Loading } from "@/components/ui/ui";
import { useAuthClaims } from "@/lib/monitoring/useAuthClaims";

// Sign-in page; signed-in users go straight to their dashboard.
export default function Login() {
  const { user, claims, ready } = useAuthClaims();
  const router = useRouter();
  useEffect(() => { if (ready && user && hasHome(claims)) router.replace(landingFor(claims)); }, [ready, user, claims, router]);
  if (!ready || (user && hasHome(claims))) return <div className="min-h-screen"><Loading /></div>;
  return <SignIn />;
}
