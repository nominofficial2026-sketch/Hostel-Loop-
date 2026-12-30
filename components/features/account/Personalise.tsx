"use client";

import { Check, Moon, Sparkles, Type } from "lucide-react";
import type { ReactNode } from "react";
import { useSession } from "@/components/providers/SessionProvider";
import { Segmented } from "@/components/ui/primitives";
import { LOOK_NAMES, LOOKS, MODES, MOTIONS, TITLES, type LookName } from "@/lib/shared/look";
import { cn } from "@/lib/utils";

/** A small drawing of the app in that theme, so the choice is made by eye and not by name. */
function Preview({ name }: { name: LookName }) {
  const c = LOOKS[name];
  return (
    <span className="flex aspect-[16/10] w-full gap-[5%] rounded-[16px] p-[6%]" style={{ background: c.canvas }} aria-hidden="true">
      <span className="flex w-[22%] flex-col gap-[7%] rounded-[8px] p-[4%]" style={{ background: c.card }}>
        <span className="h-[14%] rounded-full" style={{ background: c.brand }} />
        <span className="h-[8%] w-4/5 rounded-full bg-[#1d1d1d]/15" />
        <span className="h-[8%] w-3/5 rounded-full bg-[#1d1d1d]/15" />
      </span>
      <span className="flex flex-1 flex-col gap-[8%]">
        <span className="h-[12%] w-1/2 rounded-full bg-[#1d1d1d]" />
        <span className="flex-1 rounded-[8px]" style={{ background: c.brand }} />
        <span className="h-[24%] rounded-[8px]" style={{ background: c.card }} />
      </span>
    </span>
  );
}

function Row({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5 border-t border-border py-3.5">
      <span className="flex items-center gap-3 text-[14.5px] [&>svg]:h-5 [&>svg]:w-5 [&>svg]:text-muted-foreground">{icon}{label}</span>
      {children}
    </div>
  );
}

/** Theme, light or dark, title style and movement. Everything applies at once and saves by itself. */
export function Personalise() {
  const { t, look, setLook } = useSession();
  return (
    <div>
      <div role="radiogroup" aria-label={t("look.theme")} className="grid grid-cols-2 gap-3 pb-5 sm:grid-cols-3">
        {LOOK_NAMES.map((n) => {
          const on = look.look === n;
          return (
            <button key={n} type="button" role="radio" aria-checked={on} onClick={() => setLook({ look: n })} className={cn("group relative rounded-[22px] border-2 p-1 text-left transition-[border-color,transform] duration-300 active:scale-[0.97]", on ? "border-brand" : "border-transparent hover:border-border-strong")}>
              <Preview name={n} />
              <span className="flex h-9 items-center justify-between px-2 text-[13.5px] font-medium">
                {t(`look.${n}`)}
                {on ? <span className="grid h-5 w-5 place-items-center rounded-full bg-brand text-brand-foreground"><Check className="h-3 w-3" strokeWidth={3} aria-hidden="true" /></span> : null}
              </span>
            </button>
          );
        })}
      </div>
      <Row icon={<Moon aria-hidden="true" />} label={t("look.mode")}>
        <Segmented label={t("look.mode")} value={look.mode} onChange={(mode) => setLook({ mode })} options={MODES.map((value) => ({ value, label: t(`theme.${value}`) }))} />
      </Row>
      <Row icon={<Type aria-hidden="true" />} label={t("look.titles")}>
        <Segmented label={t("look.titles")} value={look.titles} onChange={(titles) => setLook({ titles })} options={TITLES.map((value) => ({ value, label: t(`look.${value}`) }))} />
      </Row>
      <Row icon={<Sparkles aria-hidden="true" />} label={t("look.motion")}>
        <Segmented label={t("look.motion")} value={look.motion} onChange={(motion) => setLook({ motion })} options={MOTIONS.map((value) => ({ value, label: t(`look.${value}`) }))} />
      </Row>
    </div>
  );
}
