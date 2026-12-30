"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronLeft, GripHorizontal, LockKeyhole, UserRound } from "lucide-react";
import { animate, motion, useDragControls, useMotionValue } from "motion/react";
import BlurText from "@/components/reactbits/BlurText";
import SpringCheck from "@/components/reactbits/SpringCheck";
import { ContinueButton } from "@/components/ui/ContinueButton";
import { PinPad } from "./PinPad";
import { apiPost, ApiError } from "@/lib/client/api";
import { lockAndWipe } from "@/lib/client/offline";
import { useNow, TZ } from "@/lib/client/useNow";
import { translate, type Lang } from "@/lib/shared/i18n";
import type { WorkFocus } from "@/lib/shared/work-focus";
import { cn } from "@/lib/utils";

function SmallTime() {
  const now = useNow();
  return <>{now ? new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit", hour12: true }).format(now) : " "}</>;
}

/**
 * The sign-in box, the same one on phone, tablet and desktop: Staff ID, then PIN. The page
 * around it decides where it sits and what happens after a correct PIN. Drag it by its top
 * bar; double-click the bar to send it home.
 */
export function SignInCard({ lang, reason, shown, autoFocus = true, bounds, onHeight, onSignedIn }: {
  lang: Lang;
  reason?: "idle" | "expired";
  /** Becomes true when the page's opening reaches the card; it then plays its arrival. */
  shown: boolean;
  /** Off on the phone page, so the keyboard does not cover the opening. */
  autoFocus?: boolean;
  /** How far it may be dragged from home, in px (a ref would make Motion re-base it on layout shifts). */
  bounds: { top: number; bottom: number; left: number; right: number };
  onHeight: (px: number) => void;
  onSignedIn: (focus: WorkFocus) => void;
}) {
  const [step, setStep] = useState<"id" | "pin">("id");
  const [loginId, setLoginId] = useState("");
  const [trust, setTrust] = useState(false);
  const [idProblem, setIdProblem] = useState("");
  const [shakeKey, setShakeKey] = useState(0);
  const [error, setError] = useState("");
  const [resetKey, setResetKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [settled, setSettled] = useState(false); // arrival finished: drop its filter/clip so the glass blur works
  const cardRef = useRef<HTMLDivElement>(null);
  const idRef = useRef<HTMLInputElement>(null);
  const t = (k: string) => translate(lang, k);
  const idValid = /^[a-z0-9._-]{3,40}$/i.test(loginId.trim());

  // After an idle/expired sign-out on a shared device, nothing of the previous user may remain.
  useEffect(() => {
    if (reason) void lockAndWipe();
  }, [reason]);

  useEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => onHeight(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, [onHeight]);

  useEffect(() => {
    if (shown && autoFocus && step === "id") idRef.current?.focus({ preventScroll: true });
  }, [shown, autoFocus, step]);

  async function submit(pin: string) {
    setBusy(true);
    setError("");
    try {
      await lockAndWipe();
      const r = await apiPost<{ focus?: WorkFocus }>("/api/auth/login", { login_id: loginId.trim().toLowerCase(), pin, trust });
      onSignedIn(r.focus ?? "both");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("common.retry"));
      setResetKey((k) => k + 1);
      setBusy(false);
    }
  }

  const dragControls = useDragControls();
  const cardX = useMotionValue(0);
  const cardY = useMotionValue(0);
  const sendHome = () => {
    animate(cardX, 0, { type: "spring", duration: 0.6, bounce: 0.2 });
    animate(cardY, 0, { type: "spring", duration: 0.6, bounce: 0.2 });
  };

  return (
    <motion.div
      drag
      dragListener={false}
      dragControls={dragControls}
      dragConstraints={bounds}
      dragElastic={0.08}
      dragTransition={{ bounceStiffness: 420, bounceDamping: 32 }}
      style={{ x: cardX, y: cardY }}
      whileDrag={{ scale: 1.015 }}
      className={cn("pointer-events-auto w-full max-w-[420px]", !shown && "invisible")}
    >
      <div ref={cardRef} className={cn(shown && !settled && "card-cine")} onAnimationEnd={(e) => { if (e.target === e.currentTarget) setSettled(true); }}>
        <div className="signin-card overflow-hidden rounded-[18px] border border-border bg-card/95 backdrop-blur-xl">
          {/* Top bar — the drag handle. */}
          <div
            className="flex cursor-grab touch-none select-none items-center justify-between gap-3 border-b border-border px-5 py-3 active:cursor-grabbing"
            onPointerDown={(e) => dragControls.start(e)}
            onDoubleClick={sendHome}
            aria-label="Drag to move the sign-in card. Double-click to centre it."
          >
            <span className="flex items-center gap-2">
              <GripHorizontal className="h-4 w-4 text-faint" aria-hidden="true" />
              <span className="t-cap">{t("signin.title")}</span>
            </span>
            <span className="t-meta">
              <SmallTime />
            </span>
          </div>

          <div className="card-cine-body px-6 pb-6 pt-7 sm:px-8 sm:pb-8 [@media(max-height:720px)]:!pb-4 [@media(max-height:720px)]:!pt-4">
            {/* Title + two-step progress */}
            <div className="flex items-end justify-between gap-4">
              <BlurText key={`title-${step}-${lang}`} as="h1" text={step === "id" ? t("signin.submit") : t("signin.pinTitle")} trigger="load" animateBy="letters" delay={35} stepDuration={0.4} blur={8} distance={10} className="font-display text-[26px] uppercase sm:text-[34px] leading-none" />
              <span className="t-meta pb-1">{step === "id" ? "1" : "2"} / 2</span>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-1.5" aria-hidden="true">
              <span className="h-[3px] rounded-full bg-brand" />
              <span className="relative h-[3px] overflow-hidden rounded-full bg-secondary">
                <span className={cn("absolute inset-0 origin-left rounded-full bg-brand transition-transform duration-700 [transition-timing-function:cubic-bezier(0.65,0,0.35,1)]", step === "pin" ? "scale-x-100" : "scale-x-0")} />
              </span>
            </div>
            <BlurText key={`lead-${step}-${lang}`} text={step === "id" ? t("signin.lead") : loginId} trigger="load" animateBy="words" delay={50} stepDuration={0.4} blur={6} distance={8} className="mt-4 text-[14px] leading-[1.45] text-muted-foreground" />

            {reason ? (
              <p className="mt-5 rounded-[12px] border border-dashed border-border-strong px-4 py-3 text-[13.5px] text-muted-foreground">{reason === "idle" ? t("signin.idleOut") : t("m.ended")}</p>
            ) : null}

            {step === "id" ? (
              <form
                className="mt-6"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!idValid) {
                    setIdProblem(loginId.trim() ? t("signin.idFormat") : t("signin.idEmpty"));
                    setShakeKey((k) => k + 1);
                    idRef.current?.focus();
                    return;
                  }
                  setIdProblem("");
                  setError("");
                  setStep("pin");
                }}
              >
                {/* Field: at rest the icon + "Staff ID" sit inside. Typing fades the label away and
                    each letter springs in (the real input keeps the caret, its own text is hidden). */}
                <div key={shakeKey} className={cn("group relative", shakeKey > 0 && "hl-shake")}>
                  <UserRound className="pointer-events-none absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-faint transition-colors duration-200 group-focus-within:text-brand" aria-hidden="true" />
                  <input
                    id="login"
                    ref={idRef}
                    value={loginId}
                    onChange={(e) => setLoginId(e.target.value)}
                    autoComplete="username"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    aria-label={t("signin.loginId")}
                    className="h-[64px] w-full rounded-[14px] border border-border-strong bg-background/60 pl-11 pr-12 text-[18px] tracking-[-0.01em] text-transparent caret-foreground outline-none transition-[border-color,box-shadow,background-color] duration-300 [transition-timing-function:cubic-bezier(0.23,1,0.32,1)] hover:border-foreground/40 focus:border-brand focus:bg-background focus:shadow-[0_0_0_4px_var(--brand-soft)] focus-visible:outline-none"
                  />
                  <span className={cn("pointer-events-none absolute left-[45px] top-1/2 -translate-y-1/2 text-[16px] text-muted-foreground transition-[opacity,transform] duration-300 [transition-timing-function:cubic-bezier(0.23,1,0.32,1)]", loginId ? "-translate-x-2 opacity-0" : "opacity-100")} aria-hidden="true">
                    {t("signin.loginId")}
                  </span>
                  <span className="pointer-events-none absolute inset-y-0 left-[45px] right-12 flex items-center overflow-hidden whitespace-pre text-[18px] tracking-[-0.01em] text-foreground" aria-hidden="true">
                    {loginId.split("").map((ch, i) => (
                      <span key={i} className="type-char inline-block">
                        {ch}
                      </span>
                    ))}
                  </span>
                  <span className={cn("absolute right-4 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-full bg-brand text-brand-foreground transition-[transform,opacity] duration-300 [transition-timing-function:cubic-bezier(0.34,1.56,0.64,1)]", idValid ? "scale-100 opacity-100" : "scale-50 opacity-0")} aria-hidden="true">
                    <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
                  </span>
                </div>
                {idProblem ? <p className="mt-2.5 pl-1 text-[12.5px] text-destructive" role="alert">{idProblem}</p> : null}

                {/* Off by default: most tablets are shared. */}
                <div className="mt-4">
                  <SpringCheck
                    checked={trust}
                    onChange={setTrust}
                    label={
                      <span className="block leading-[1.3]">
                        {t("signin.trust")}
                        <span className="block text-[12.5px] text-muted-foreground">{t("signin.trustHint")}</span>
                      </span>
                    }
                    ariaLabel={`${t("signin.trust")}. ${t("signin.trustHint")}`}
                    color="var(--foreground)"
                    fillColor="var(--brand)"
                    checkColor="var(--brand-foreground)"
                    boxSize={24}
                    boxRadius={8}
                    fontSize={15}
                    doneOpacity={1}
                    strike="none"
                  />
                </div>

                <ContinueButton className="mt-5">
                  <span className="capsule-roll">
                    <span>{t("signin.continue")}</span>
                    <span aria-hidden="true">{t("signin.continue")}</span>
                  </span>
                </ContinueButton>
                <div className="mt-5 flex items-center gap-2 text-[12.5px] text-muted-foreground">
                  <LockKeyhole className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <BlurText key={`never-${lang}`} text={t("signin.neverShare")} trigger="load" animateBy="words" delay={40} stepDuration={0.35} blur={6} distance={6} />
                </div>
              </form>
            ) : (
              <div className="hl-fade-up mt-4">
                <button type="button" onClick={() => { setStep("id"); setError(""); }} className="mb-3 inline-flex h-9 items-center gap-1 rounded-full bg-secondary pl-2 pr-3.5 text-[13px] font-medium text-foreground transition-colors hover:bg-foreground hover:text-background">
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" /> {t("common.back")}
                </button>
                <PinPad onComplete={(pin) => void submit(pin)} busy={busy} error={error} resetKey={resetKey} label={t("signin.pin")} compact />
              </div>
            )}
          </div>
        </div>
      </div>
    </motion.div>
  );
}
