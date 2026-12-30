"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Logo } from "@/components/brand/Logo";

const SHOWN_KEY = "hl_booted";
/** The logo has drawn itself and been seen; the page takes over from here. */
const LOGO_MS = 1700;
/** On sign-in the splash stays underneath until the blue has poured over it. */
const COVERED_MS = 1200;

/** Milliseconds until the page may start its own entrance (0 when the splash is not showing). */
export function bootRemainingMs(): number {
  if (typeof window === "undefined" || document.documentElement.dataset.booted) return 0;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return 0;
  return Math.max(0, LOGO_MS - performance.now());
}

/**
 * First thing on screen when the app opens: the logo draws itself once, in black. Then the
 * sign-in page pours its blue over it, or, for someone already signed in, it fades into the app.
 * Shown once per browser tab: an inline script in app/layout.tsx sets `data-booted` on later
 * loads. Tap to skip. People who prefer reduced motion never see it.
 */
export function BootSplash() {
  const signIn = usePathname().endsWith("/sign-in");
  const [phase, setPhase] = useState<"logo" | "leaving" | "gone">("logo");
  const [arriving, setArriving] = useState(true); // in the server HTML; CSS shows it only with data-handoff

  // Straight after sign-in: the page opens under the welcome's blue, which then lifts away.
  useEffect(() => {
    if (!document.documentElement.dataset.handoff) {
      setArriving(false);
      return;
    }
    try {
      sessionStorage.removeItem("hl_handoff");
    } catch {
      /* storage blocked */
    }
    const id = setTimeout(() => {
      setArriving(false);
      delete document.documentElement.dataset.handoff;
    }, 1300);
    return () => clearTimeout(id);
  }, []);

  useEffect(() => {
    if (document.documentElement.dataset.booted) {
      setPhase("gone");
      return;
    }
    try {
      sessionStorage.setItem(SHOWN_KEY, "1");
    } catch {
      /* storage blocked: the logo simply shows again next time */
    }
    const id = setTimeout(() => setPhase("leaving"), bootRemainingMs());
    return () => clearTimeout(id);
  }, []);

  useEffect(() => {
    if (phase !== "leaving") return;
    const id = setTimeout(() => setPhase("gone"), signIn ? COVERED_MS : 450);
    return () => clearTimeout(id);
  }, [phase, signIn]);

  return (
    <>
      {arriving ? <div className="handoff-arrival fixed inset-0 z-[300]" aria-hidden="true" /> : null}
      {phase === "gone" ? null : (
        <div className={`boot-splash fixed inset-0 z-[300] grid place-items-center bg-background text-foreground ${phase === "leaving" && !signIn ? "boot-leave" : ""}`} onPointerDown={() => setPhase("leaving")} aria-hidden="true">
          <Logo draw className="w-[104px] md:w-[132px]" />
        </div>
      )}
    </>
  );
}
