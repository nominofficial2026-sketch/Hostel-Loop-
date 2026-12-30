"use client";

import { useEffect } from "react";
import { Logo } from "@/components/brand/Logo";
import type { WorkFocus } from "@/lib/shared/work-focus";
import { translate, type Lang } from "@/lib/shared/i18n";

const TOTAL_MS = 2300;
const HANDOFF_KEY = "hl_handoff";

/**
 * Welcome after sign-in, shown once the blue has covered the screen: the logo for
 * this person's work draws itself, the greeting rises, a thin progress line runs, then Home opens.
 * The next page opens under the same blue and lifts it away (BootSplash "arrival"), so the
 * journey never cuts to a blank screen.
 */
export function SignInHandoff({ focus, lang, onDone }: { focus: WorkFocus; lang: Lang; onDone: () => void }) {
  useEffect(() => {
    try {
      sessionStorage.setItem(HANDOFF_KEY, "1");
    } catch {
      /* the next page simply opens without that lift */
    }
    const done = setTimeout(onDone, TOTAL_MS);
    return () => clearTimeout(done);
  }, [onDone]);

  return (
    <div className="handoff-welcome fixed inset-0 z-[250] grid place-items-center text-white" role="status" aria-live="polite">
      <div className="flex flex-col items-center px-6 text-center">
        <Logo draw focus={focus} className="w-[104px] md:w-[132px]" />
        <p className="handoff-line mt-7 font-display text-[clamp(1.75rem,1.2rem+2.4vw,3.6rem)] uppercase leading-none">{translate(lang, "welcome.title")}</p>
        <p className="handoff-line mt-2.5 text-[14px] md:text-[16px] text-white" style={{ animationDelay: "0.75s" }}>
          {translate(lang, "welcome.line")}
        </p>
        <span className="mt-7 block h-[2px] w-40 overflow-hidden rounded-full bg-white/25">
          <span className="handoff-progress block h-full w-full origin-left bg-white" />
        </span>
      </div>
    </div>
  );
}
