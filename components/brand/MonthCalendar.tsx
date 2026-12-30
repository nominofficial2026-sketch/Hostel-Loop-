"use client";

import { useMemo } from "react";
import type { Lang } from "@/lib/shared/i18n";
import { cn } from "@/lib/utils";

const LOCALE: Record<Lang, string> = { en: "en-IN", kn: "kn-IN", hi: "hi-IN" };

/**
 * This month, filling whatever space it is given: the seven columns take the full width and the
 * weeks share the full height. Days settle in one after another; today is the blue one.
 */
export function MonthCalendar({ timeZone, lang }: { timeZone: string; lang: Lang }) {
  const cal = useMemo(() => {
    const [y, m, d] = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()).split("-").map(Number);
    const first = new Date(Date.UTC(y, m - 1, 1));
    const locale = LOCALE[lang] ?? "en-IN";
    return {
      year: y,
      month: new Intl.DateTimeFormat(locale, { month: "long", timeZone: "UTC" }).format(first),
      // 1–7 Jan 2023 ran Sunday to Saturday
      weekdays: Array.from({ length: 7 }, (_, i) => new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" }).format(new Date(Date.UTC(2023, 0, 1 + i)))),
      days: new Date(Date.UTC(y, m, 0)).getUTCDate(),
      start: first.getUTCDay(),
      today: d,
    };
  }, [timeZone, lang]);
  const weeks = Math.ceil((cal.start + cal.days) / 7);

  return (
    <div className="flex h-full w-full flex-col p-4 md:p-7">
      <p className="flex items-baseline justify-between font-display uppercase leading-none">
        <span className="text-[clamp(1.9rem,1.5rem+2vw,3.2rem)]">{cal.month}</span>
        <span className="text-[clamp(1.2rem,1rem+0.8vw,1.8rem)] text-muted-foreground">{cal.year}</span>
      </p>
      <div className="mt-4 grid grid-cols-7 border-b border-border pb-2 text-center text-[13px] text-muted-foreground md:mt-6 md:text-[15px]" aria-hidden="true">
        {cal.weekdays.map((w) => <span key={w}>{w}</span>)}
      </div>
      <ol className="mt-2 grid min-h-0 flex-1 grid-cols-7 gap-1" style={{ gridTemplateRows: `repeat(${weeks}, minmax(0, 1fr))` }}>
        {Array.from({ length: cal.days }, (_, i) => {
          const day = i + 1;
          const today = day === cal.today;
          return (
            <li key={day} aria-current={today ? "date" : undefined} style={{ gridColumnStart: i === 0 ? cal.start + 1 : undefined, animationDelay: `${i * 14}ms` }} className={cn("cam-card grid place-items-center rounded-[14px] num text-[17px] md:text-[21px]", today ? "bg-brand font-medium text-brand-foreground" : day < cal.today ? "text-muted-foreground" : "")}>
              {day}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
