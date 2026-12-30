"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence, useReducedMotionConfig } from "motion/react";
import { ArrowLeft } from "lucide-react";
import { cn } from "@/lib/utils";

export type Origin = { top: number; left: number; width: number; height: number; radius?: number };

/** Read a button's box so a layer can grow out of it: `onClick={(e) => open(originOf(e))}`. */
export function originOf(e: { currentTarget: Element }): Origin {
  const r = e.currentTarget.getBoundingClientRect();
  const radius = parseFloat(getComputedStyle(e.currentTarget).borderTopLeftRadius) || 14;
  return { top: r.top, left: r.left, width: r.width, height: r.height, radius };
}

/* All open layers share one browser-history entry, so the phone's back gesture steps back through
   them and swapping one layer for another never closes the new one by accident. */
const stack: Array<{ back: () => void }> = [];
let ignorePop = false;
const pushEntry = () => {
  if (!history.state?.hlLayer) history.pushState({ hlLayer: true }, "");
};
function onPop() {
  if (ignorePop) {
    ignorePop = false;
    return;
  }
  stack.at(-1)?.back();
  // still open (it only went back one step): keep the back gesture working
  setTimeout(() => stack.length && pushEntry(), 60);
}
function onKey(e: KeyboardEvent) {
  if (e.key === "Escape") stack.at(-1)?.back();
}
function enter(entry: { back: () => void }) {
  if (!stack.length) {
    window.addEventListener("popstate", onPop);
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
  }
  stack.push(entry);
  pushEntry();
  return () => {
    stack.splice(stack.indexOf(entry), 1);
    setTimeout(() => {
      if (stack.length) return;
      document.body.style.overflow = "";
      window.removeEventListener("keydown", onKey);
      if (history.state?.hlLayer) {
        ignorePop = true;
        history.back();
      } else window.removeEventListener("popstate", onPop);
    }, 0);
  };
}

/**
 * A card that grows out of the button that opened it and lies over the current screen, with a
 * back arrow instead of scrolling.
 *
 * Smoothness: only `transform` and `opacity` move, so the graphics chip does the work and the
 * motion stays even on slow tablets. An empty surface scales from the button's box to the full
 * screen; the content never stretches, it rises on top once the surface is nearly there.
 */
export function LayerSheet({
  open,
  origin,
  onBack,
  title,
  children,
  tone = "light",
  footer,
}: {
  open: boolean;
  origin: Origin | null;
  onBack: () => void;
  title?: ReactNode;
  children: ReactNode;
  tone?: "light" | "dark";
  footer?: ReactNode;
}) {
  const [mounted, setMounted] = useState(false);
  const [view, setView] = useState({ w: 0, h: 0 });
  const still = useReducedMotionConfig();
  const backRef = useRef<HTMLButtonElement>(null);
  const entry = useRef({ back: onBack });
  useEffect(() => setMounted(true), []);
  useEffect(() => {
    entry.current.back = onBack;
  }, [onBack]);
  useLayoutEffect(() => {
    const fit = () => setView({ w: window.innerWidth, h: window.innerHeight });
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);

  useEffect(() => {
    if (!open) return;
    const focus = setTimeout(() => backRef.current?.focus({ preventScroll: true }), 460);
    const leave = enter(entry.current);
    return () => {
      clearTimeout(focus);
      leave();
    };
  }, [open]);

  if (!mounted) return null;
  const o = origin ?? { top: view.h / 2 - 30, left: view.w / 2 - 120, width: 240, height: 60 };
  const button = `translate3d(${o.left}px, ${o.top}px, 0) scale(${o.width / (view.w || 1)}, ${o.height / (view.h || 1)})`;
  const full = "translate3d(0px, 0px, 0) scale(1, 1)";
  const ease = [0.32, 0.72, 0, 1] as const;
  const time = still ? 0.01 : 0.44;

  return createPortal(
    <AnimatePresence>
      {open ? (
        <motion.div key="layer" role="dialog" aria-modal="true" className={cn("fixed inset-0 z-[120] overflow-hidden", tone === "dark" ? "text-white" : "text-foreground")}>
          <motion.div
            aria-hidden="true"
            className={cn("absolute inset-0 origin-top-left rounded-[28px] will-change-transform", tone === "dark" ? "bg-[#0b0b0c]" : "bg-background")}
            initial={{ transform: button, opacity: 0 }}
            animate={{ transform: full, opacity: 1, borderRadius: 0, transition: { transform: { duration: time, ease }, opacity: { duration: 0.12 }, borderRadius: { delay: time, duration: 0 } } }}
            exit={{ transform: button, opacity: 0, transition: { transform: { duration: time * 0.8, ease }, opacity: { delay: time * 0.55, duration: 0.12 } } }}
          />
          <motion.div
            className="relative flex h-full flex-col"
            initial={{ opacity: 0, transform: "translate3d(0, 22px, 0)" }}
            animate={{ opacity: 1, transform: "translate3d(0, 0px, 0)", transition: { delay: still ? 0 : 0.16, duration: time, ease } }}
            exit={{ opacity: 0, transition: { duration: 0.1 } }}
          >
            <header className="flex shrink-0 items-center gap-3 px-4 pb-3 pt-[max(16px,env(safe-area-inset-top))] sm:px-6">
              <button
                ref={backRef}
                type="button"
                onClick={onBack}
                aria-label="Back"
                className={cn("grid h-14 w-14 shrink-0 place-items-center rounded-full transition-transform active:scale-95", tone === "dark" ? "bg-white/12 text-white hover:bg-white/20" : "border border-border bg-card text-foreground hover:bg-secondary")}
              >
                <ArrowLeft className="h-6 w-6" />
              </button>
              {title ? <h2 className="min-w-0 truncate font-display text-[19px] uppercase md:text-[26px] leading-none">{title}</h2> : null}
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">{children}</div>
            {footer ? <div className="shrink-0 px-4 pb-[max(16px,env(safe-area-inset-bottom))] pt-3 sm:px-6">{footer}</div> : null}
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>,
    document.body,
  );
}
