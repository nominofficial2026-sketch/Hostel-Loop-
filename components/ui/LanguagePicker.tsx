"use client";

import { Loader2 } from "lucide-react";
import { LANG_NAMES, type Lang } from "@/lib/shared/i18n";
import { cn } from "@/lib/utils";

/** Each language is shown by the first letter of its own script, so nobody has to read English to find theirs. */
const LETTER: Record<Lang, string> = { en: "A", kn: "ಕ", hi: "अ" };
const LANGS = Object.keys(LANG_NAMES) as Lang[];

/**
 * Language choice used everywhere: three round letters; the chosen one opens into a blue
 * capsule with the language's own name. Large targets (48px), no flags.
 */
export function LanguagePicker({ value, onChange, label, className }: { value: Lang; onChange: (l: Lang) => void; label: string; className?: string }) {
  return (
    <div role="radiogroup" aria-label={label} className={cn("inline-flex items-center gap-1 rounded-full border border-border bg-card p-1.5 shadow-[0_10px_30px_-18px_rgba(29,29,29,0.45)]", className)}>
      {LANGS.map((l) => {
        const on = l === value;
        return (
          <button
            key={l}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={LANG_NAMES[l]}
            lang={l}
            onClick={() => onChange(l)}
            className={cn("group flex h-12 min-w-12 items-center justify-center rounded-full transition-[background-color,color,transform] duration-300 active:scale-95", on ? "bg-brand text-brand-foreground" : "text-foreground hover:bg-secondary")}
          >
            <span className={cn("grid shrink-0 place-items-center rounded-full text-[19px] font-medium leading-none transition-[width,height,margin,background-color,color] duration-500 [transition-timing-function:cubic-bezier(0.34,1.36,0.64,1)]", on ? "ml-1.5 h-9 w-9 bg-brand-foreground text-brand" : "h-12 w-12")} aria-hidden="true">
              {LETTER[l]}
            </span>
            {/* 0fr → 1fr opens the name to exactly its own width, whatever the script */}
            <span className={cn("grid transition-[grid-template-columns,opacity] duration-500 [transition-timing-function:cubic-bezier(0.23,1,0.32,1)]", on ? "grid-cols-[1fr] opacity-100" : "grid-cols-[0fr] opacity-0")} aria-hidden="true">
              <span className="overflow-hidden whitespace-nowrap text-[16px] font-medium leading-[1.6]">
                <span className="block pl-2.5 pr-5">{LANG_NAMES[l]}</span>
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** First sign-in: the same three letters as large cards. */
export function LanguageCards({ value, busy, onChange, label }: { value: Lang; busy: Lang | null; onChange: (l: Lang) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="grid w-full grid-cols-3 gap-3">
      {LANGS.map((l) => {
        const on = l === (busy ?? value);
        return (
          <button
            key={l}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={!!busy}
            lang={l}
            onClick={() => onChange(l)}
            className={cn("flex aspect-[4/5] flex-col items-center justify-between rounded-[22px] border p-4 transition-[background-color,color,border-color,transform] duration-300 active:scale-[0.97]", on ? "border-brand bg-brand text-brand-foreground" : "border-border bg-card hover:border-border-strong")}
          >
            <span className="grid flex-1 place-items-center text-[clamp(2.2rem,9vw,4.5rem)] font-medium leading-none" aria-hidden="true">{busy === l ? <Loader2 className="h-9 w-9 animate-spin" /> : LETTER[l]}</span>
            <span className="text-[16px] font-medium">{LANG_NAMES[l]}</span>
          </button>
        );
      })}
    </div>
  );
}
