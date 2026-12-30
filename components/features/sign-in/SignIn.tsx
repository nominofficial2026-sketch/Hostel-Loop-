"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion } from "motion/react";
import TechText from "@/components/reactbits/TechText";
import BlurText from "@/components/reactbits/BlurText";
import { BlobCurtain } from "@/components/brand/BlobCurtain";
import { BlobOcean, OCEAN_REACH } from "@/components/brand/BlobOcean";
import { bootRemainingMs } from "@/components/shell/BootSplash";
import { LanguagePicker } from "@/components/ui/LanguagePicker";
import { rememberLang, savedLang } from "@/lib/client/lang";
import { translate, type Lang } from "@/lib/shared/i18n";
import type { WorkFocus } from "@/lib/shared/work-focus";
import { cn } from "@/lib/utils";
import { SignInCard } from "./SignInCard";
import { SignInHandoff } from "./SignInHandoff";

/**
 * The opening, the same on phone, tablet and desktop:
 *   logo   the shirt and box draw themselves in black (BootSplash)
 *   pour   blue pours down over the whole screen
 *   word   HOSTEL LOOP assembles in the middle
 *   named  languages appear, and the tagline on wide screens
 *   lift   the blue lifts and takes the word up with it; on wide screens an ocean rises at the bottom
 *   card   the sign-in box arrives in front
 */
const BEATS = ["logo", "pour", "word", "named", "lift", "card"] as const;
type Beat = (typeof BEATS)[number];
/** Milliseconds after the logo has been drawn. */
const AT: Record<Exclude<Beat, "logo">, number> = { pour: 0, word: 950, named: 2300, lift: 3200, card: 3750 };
const EASE = [0.65, 0, 0.35, 1] as const;
const LIFT_S = 1.2;

// Phone layout, in px
const HEAD = 88; // language row
const FOOT = 20;

/** Sign-in. `phone` is the /m version: same card and opening, with the blue resting behind the name. */
export function SignIn({ reason, phone = false }: { reason?: "idle" | "expired"; phone?: boolean }) {
  const [lang, setLang] = useState<Lang>("en");
  const [beat, setBeat] = useState<Beat>("logo");
  const [still, setStill] = useState(false); // reduced motion: start at the end
  const [onPaper, setOnPaper] = useState(false); // the blue has passed the word: it turns black
  const [atSea, setAtSea] = useState(false); // the tagline has reached the ocean: it turns white again
  const [stage, setStage] = useState({ w: 0, h: 0 });
  const [cardH, setCardH] = useState(0);
  const [footerH, setFooterH] = useState(56);
  const [handoff, setHandoff] = useState<WorkFocus | null>(null);
  const [welcome, setWelcome] = useState(false);
  const footerRef = useRef<HTMLElement>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const reached = (b: Beat) => BEATS.indexOf(beat) >= BEATS.indexOf(b);
  const lifted = reached("lift");
  const t = (k: string) => translate(lang, k);

  useEffect(() => {
    setLang(savedLang());
    const fit = () => setStage({ w: window.innerWidth, h: window.innerHeight });
    fit();
    window.addEventListener("resize", fit);
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setStill(true);
      setBeat("card");
    } else {
      const t0 = bootRemainingMs();
      timers.current = (Object.keys(AT) as Array<keyof typeof AT>).map((b) => setTimeout(() => setBeat(b), t0 + AT[b]));
    }
    return () => {
      timers.current.forEach(clearTimeout);
      window.removeEventListener("resize", fit);
    };
  }, []);

  useEffect(() => {
    if (!lifted) return;
    const ids = [setTimeout(() => setOnPaper(true), LIFT_S * 520), setTimeout(() => setAtSea(true), LIFT_S * 660)];
    return () => ids.forEach(clearTimeout);
  }, [lifted]);

  useEffect(() => {
    const el = footerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setFooterH(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  /** A tap anywhere goes straight to the card. */
  const skip = () => {
    if (reached("card")) return;
    timers.current.forEach(clearTimeout);
    setBeat("card");
  };
  const showWelcome = useCallback(() => setWelcome(true), []);
  const openHome = useCallback(() => window.location.replace(phone ? "/m/home" : "/dashboard"), [phone]);
  const signedIn = useCallback((focus: WorkFocus) => {
    (document.activeElement as HTMLElement | null)?.blur(); // put a phone keyboard away first
    setHandoff(focus);
  }, []);

  // ------------------------------------------------------------ where things sit
  const { w } = stage;
  const h = phone ? stage.h : Math.max(stage.h, 640);
  const wordSize = phone ? Math.round(Math.min(w, 480) * 0.115) : Math.round(Math.min(Math.max(w * (w < 640 ? 0.16 : w < 1100 ? 0.19 : 0.152), 60), 300));
  const wordH = wordSize * 1.12;
  const roomy = h >= 760;
  const wordTop = phone ? HEAD + (roomy ? 24 : 6) : h * 0.28 - wordH / 2;
  const wordEnd = wordTop + wordH;
  // Phone: how much of the blue's drape can show between the word and the card.
  const drapeRoom = Math.max(40, Math.min(roomy ? 140 : 90, h - FOOT - cardH - wordEnd));
  const between = useMemo(() => (phone ? { top: wordEnd, bottom: wordEnd + drapeRoom } : undefined), [phone, wordEnd, drapeRoom]);
  const taglineTop = h / 2 + wordH * 0.46; // just under the centred word
  const taglineRest = h - footerH - 40;
  const surface = Math.min(h * 0.74, taglineRest - OCEAN_REACH - 16);
  // Phone: below the blue's edge. Wide: over the lower half of the word. Both climb when the PIN step grows.
  const cardIdeal = wordTop + wordH * 0.7;
  const cardTop = phone
    ? Math.max(12, Math.min(wordEnd + drapeRoom, h - FOOT - cardH))
    : cardH
      ? Math.max(12, Math.min(cardIdeal, Math.max(92, taglineRest - 20 - cardH), h - cardH - 12))
      : cardIdeal;
  const pageH = phone ? Math.max(h, cardTop + cardH + FOOT) : h;
  const sideRoom = Math.max(0, (w - Math.min(420, w - 32)) / 2 - 10);
  const headerHidden = !!handoff || (reached("card") && cardTop < HEAD - 8);

  return (
    // Sits above the splash and lets the logo show through until the blue covers it.
    <div className={cn("relative z-[310] min-h-dvh overflow-hidden safe-t", reached("word") && "bg-background")} style={{ height: pageH || undefined }} onPointerDown={skip}>
      <BlobCurtain level={handoff ? "full" : !reached("pour") || still ? (still && phone ? "rest" : "above") : !lifted ? "full" : phone ? "rest" : "above"} between={between} onFull={handoff ? showWelcome : undefined} className={cn("pointer-events-none fixed inset-0", handoff ? "z-[240]" : "z-[1]")} />
      {phone || !h ? null : <BlobOcean surface={surface} height={h} risen={lifted} />}
      {handoff && welcome ? <SignInHandoff focus={handoff} lang={lang} onDone={openHome} /> : null}

      {reached("named") && !headerHidden ? (
        <header className="stage-in absolute inset-x-0 top-0 z-30 flex justify-center px-4 pt-[max(16px,env(safe-area-inset-top))] sm:pt-7">
          <LanguagePicker
            value={lang}
            label={t("header.language")}
            onChange={(l) => {
              setLang(l);
              rememberLang(l);
            }}
          />
        </header>
      ) : null}

      {reached("word") && w ? (
        <motion.div className="absolute inset-x-0 top-0 z-10 font-display" style={{ height: wordH }} initial={{ y: still ? wordTop : (h - wordH) / 2 }} animate={{ y: lifted ? wordTop : (h - wordH) / 2 }} transition={{ duration: still ? 0 : LIFT_S, ease: EASE }} aria-label="Hostel Loop">
          <TechText text="HOSTEL LOOP" color={onPaper && !phone ? "var(--foreground)" : "#ffffff"} fontSize={wordSize} fontWeight={400} intro={still ? "none" : "assemble"} introDuration={1.3} labels={false} specks={phone ? 6 : 8} guides={false} selection={false} draggable={false} align="center" className="font-display" />
        </motion.div>
      ) : null}

      {!phone && reached("named") ? (
        <motion.div className={cn("absolute inset-x-0 top-0 z-10 flex flex-wrap items-baseline justify-center gap-x-[0.3em] px-4 text-center font-display text-[18px] uppercase leading-none sm:text-[24px]", onPaper && !atSea ? "text-foreground" : "text-white")} initial={{ y: still ? taglineRest : taglineTop }} animate={{ y: lifted ? taglineRest : taglineTop }} transition={{ duration: still ? 0 : LIFT_S, ease: EASE }}>
          <BlurText as="span" text={`${t("hero.one")} ${t("hero.two")}`} trigger="load" animateBy="words" delay={80} stepDuration={0.35} blur={8} distance={12} className="justify-center" />
          <BlurText as="span" text={`— ${t("hero.three")}`} trigger="load" animateBy="words" delay={80} stepDuration={0.35} blur={8} distance={12} className="justify-center opacity-70" />
        </motion.div>
      ) : null}

      <div className="pointer-events-none absolute inset-x-0 z-20 flex justify-center px-4 transition-[top] duration-700 [transition-timing-function:cubic-bezier(0.65,0,0.35,1)]" style={{ top: cardTop }}>
        <SignInCard lang={lang} reason={reason} shown={reached("card")} autoFocus={!phone} bounds={{ top: -(cardTop - 12), bottom: Math.max(0, pageH - cardTop - cardH - 12), left: -sideRoom, right: sideRoom }} onHeight={setCardH} onSignedIn={signedIn} />
      </div>

      {phone ? null : (
        <footer ref={footerRef} className={cn("absolute inset-x-0 bottom-0 z-0 flex flex-col gap-1.5 border-t border-white/25 px-4 py-4 opacity-0 sm:flex-row-reverse sm:items-center sm:justify-end sm:gap-6 sm:px-8", reached("card") && "stage-in")} style={{ animationDelay: "500ms" }}>
          <p className="max-w-[60ch] text-[12.5px] leading-[1.45] text-white">{t("hero.support")}</p>
          <p className="t-cap shrink-0 !text-white">Shree Swaminarayan Gurukul</p>
        </footer>
      )}
    </div>
  );
}
