"use client";

import { useCallback, useEffect, useState } from "react";
import { Delete } from "lucide-react";
import CodeSlots from "@/components/reactbits/CodeSlots";
import { cn } from "@/lib/utils";

/**
 * Six-digit PIN entry: masked slots (React Bits CodeSlots — digits spring into place, paste and
 * keyboard supported) + large keypad for tablets. Works with a hardware keyboard too.
 * Calls onComplete when the sixth digit is entered; the parent shows errors via `error` and
 * bumps `resetKey` to clear the dots.
 */
export function PinPad({ onComplete, busy, error, resetKey, label = "Enter your PIN", compact: compactProp }: { onComplete: (pin: string) => void; busy?: boolean; error?: string; resetKey?: number; label?: string; compact?: boolean }) {
  // Narrow phones always get the compact pad so it fits inside a card.
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 420px)");
    const on = () => setNarrow(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  const compact = compactProp || narrow;
  const [pin, setPin] = useState("");
  const [shake, setShake] = useState(0);

  useEffect(() => {
    setPin("");
    if (error) setShake((s) => s + 1);
  }, [resetKey, error]);

  const press = useCallback(
    (k: string) => {
      if (busy) return;
      setPin((p) => {
        if (k === "back") return p.slice(0, -1);
        if (p.length >= 6) return p;
        const next = p + k;
        if (next.length === 6) setTimeout(() => onComplete(next), 90);
        return next;
      });
    },
    [busy, onComplete],
  );

  // Typing or pasting straight into the slots (desktop keyboards).
  const typed = useCallback(
    (code: string) => {
      if (busy) return;
      const clean = code.replace(/\D/g, "").slice(0, 6);
      setPin(clean);
      if (clean.length === 6) setTimeout(() => onComplete(clean), 90);
    },
    [busy, onComplete],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === "Backspace") press("back");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [press]);

  const key = cn(
    "grid place-items-center rounded-full font-medium tabular-nums transition-[background-color,transform] duration-100 active:scale-[0.94] active:bg-secondary disabled:opacity-40",
    compact ? "h-[clamp(46px,8dvh,60px)] w-[clamp(46px,8dvh,60px)] text-[24px]" : "h-[76px] w-[76px] text-[28px]",
  );

  return (
    <div className="flex flex-col items-center">
      <p className="text-[15px] font-medium text-muted-foreground" id="pin-label">
        {label}
      </p>
      <div key={shake} className={cn("mt-4 flex w-full justify-center", shake > 0 && "hl-shake")} role="status" aria-live="polite" aria-label={`${pin.length} of 6 digits entered`}>
        <CodeSlots
          length={6}
          value={pin}
          onChange={typed}
          mask
          caret={false}
          disabled={busy}
          status={error ? "error" : "idle"}
          accentColor="var(--brand)"
          inkColor="var(--foreground)"
          slotColor="var(--card)"
          digitColor="var(--foreground)"
          dangerColor="var(--destructive)"
          // Slot row is exactly as wide as the keypad below it (compact 228px, full 292px).
          slotSize={compact ? 36 : 48}
          gap={6}
          radius={9.5}
          ariaLabel={label}
        />
      </div>
      <p className="mt-2.5 min-h-5 text-center text-[13.5px] font-medium text-destructive" role="alert">
        {error ?? ""}
      </p>
      <div className={cn("mt-2 grid grid-cols-3 justify-items-center", compact ? "gap-x-6 gap-y-3" : "gap-x-8 gap-y-4")} aria-labelledby="pin-label">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
          <button key={d} type="button" className={cn(key, "bg-muted")} onClick={() => press(d)} disabled={busy}>
            {d}
          </button>
        ))}
        <span />
        <button type="button" className={cn(key, "bg-muted")} onClick={() => press("0")} disabled={busy}>
          0
        </button>
        <button type="button" className={cn(key, "text-muted-foreground")} onClick={() => press("back")} disabled={busy || !pin} aria-label="Delete last digit">
          <Delete className="h-6 w-6" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
