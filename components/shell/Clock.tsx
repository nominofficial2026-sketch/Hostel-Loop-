"use client";

import Counter from "@/components/reactbits/Counter";
import { TZ, useNow } from "@/lib/client/useNow";

/** Live 12-hour clock in the branch timezone. Digits roll (React Bits Counter); medium weight, tight tracking. */
export function Clock({ size = "lg" }: { size?: "lg" | "md" }) {
  const now = useNow();
  const parts = now ? new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit", hour12: true }).formatToParts(now) : [];
  const h = Number(parts.find((p) => p.type === "hour")?.value ?? 12);
  const m = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  const ampm = (parts.find((p) => p.type === "dayPeriod")?.value ?? "").toUpperCase();
  const date = now ? new Intl.DateTimeFormat("en-IN", { timeZone: TZ, weekday: "long", day: "numeric", month: "long" }).format(now) : "";
  const fs = size === "lg" ? "clamp(4.5rem, 3rem + 6vw, 7.5rem)" : "clamp(3.4rem, 2.6rem + 3vw, 4.75rem)";
  return (
    <div className="text-center" aria-label={now ? `Time ${h}:${String(m).padStart(2, "0")} ${ampm}, ${date}` : undefined}>
      <div className="flex items-baseline justify-center leading-none tracking-[-0.045em]" style={{ fontSize: fs, fontWeight: 500 }} aria-hidden="true">
        {now ? (
          <>
            <Counter value={h} minDigits={1} fontSize={fs} fontWeight={500} intro={false} />
            <span className="px-[0.03em] text-faint">:</span>
            <Counter value={m} minDigits={2} fontSize={fs} fontWeight={500} intro={false} />
            <span className="t-meta ml-[0.6em] self-start pt-[0.4em] !text-foreground">{ampm}</span>
          </>
        ) : (
          <span className="opacity-0">00:00</span>
        )}
      </div>
      <p className="t-meta mt-4">{date || " "}</p>
    </div>
  );
}
