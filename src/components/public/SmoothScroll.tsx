"use client";
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { ReactLenis, useLenis } from "lenis/react";
import "lenis/dist/lenis.css";

/** Jumps to the top on page change (Lenis keeps its own scroll position otherwise). */
function ResetOnNavigate() {
  const lenis = useLenis();
  const pathname = usePathname();
  useEffect(() => {
    lenis?.scrollTo(0, { immediate: true });
  }, [pathname, lenis]);
  return null;
}

/**
 * Lenis smooth scrolling for the public website only. The admin and employee panels keep native scrolling, because
 * their sidebars, tables and dialogs scroll inside their own containers.
 * `respectReducedMotion` (on by default) turns smoothing off for people who ask their OS for less motion.
 */
export function SmoothScroll({ children }: { children: React.ReactNode }) {
  return (
    <ReactLenis
      root
      options={{
        lerp: 0.05,
        wheelMultiplier: 1,
        anchors: true,
        allowNestedScroll: true,
        stopInertiaOnNavigate: true,
      }}
    >
      <ResetOnNavigate />
      {children}
    </ReactLenis>
  );
}
