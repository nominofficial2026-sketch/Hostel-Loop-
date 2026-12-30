"use client";

import { useState, type ReactNode } from "react";
import { Check, ChevronLeft, Copy } from "lucide-react";
import { cn } from "@/lib/utils";

/** A button as it is written on Google's page, so it is easy to spot there. */
export function Tap({ children }: { children: ReactNode }) {
  return <span className="mx-0.5 inline-flex items-center whitespace-nowrap rounded-[8px] bg-brand px-2.5 py-1 text-[13.5px] font-medium leading-none text-brand-foreground">{children}</span>;
}

/** Text to type on Google's page. A tap copies it. */
export function Typed({ children }: { children: string }) {
  const [copied, copy] = useCopy();
  return (
    <button type="button" onClick={() => copy(children)} className="mx-0.5 inline-flex items-center gap-1.5 whitespace-nowrap rounded-[8px] bg-secondary px-2.5 py-1 text-[13.5px] font-medium leading-none" aria-label={`Copy ${children}`}>
      {children} {copied ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5 text-muted-foreground" />}
    </button>
  );
}

export function useCopy(): [boolean, (text: string) => void] {
  const [copied, setCopied] = useState(false);
  return [
    copied,
    (text) => {
      void navigator.clipboard?.writeText(text).then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      }, () => undefined);
    },
  ];
}

/** What to do on Google's page, in order. */
export function Todo({ items }: { items: ReactNode[] }) {
  return (
    <ol className="space-y-2.5 [@media(max-height:800px)]:space-y-1.5">
      {items.map((item, i) => (
        <li key={i} className="flex items-start gap-3 text-[15px] leading-[1.6]">
          <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-secondary text-[12px] font-medium">{i + 1}</span>
          <span className="min-w-0">{item}</span>
        </li>
      ))}
    </ol>
  );
}

/** A long address with its own copy button. */
export function CopyLine({ value }: { value: string }) {
  const [copied, copy] = useCopy();
  return (
    <button type="button" onClick={() => copy(value)} className="flex min-h-[52px] w-full items-center gap-3 rounded-[14px] border border-border-strong bg-background/60 px-4 text-left transition-transform active:scale-[0.99]">
      <span className="min-w-0 flex-1 break-all py-2 text-[13px] leading-[1.35]">{value}</span>
      <span className="inline-flex shrink-0 items-center gap-1.5 text-[13px] font-medium text-brand">{copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}{copied ? "Copied" : "Copy"}</span>
    </button>
  );
}

/** One of two big answers to a question. */
export function Answer({ title, sub, onClick }: { title: string; sub: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="w-full rounded-[18px] border border-border-strong bg-background/60 px-5 py-5 text-left transition-[transform,border-color,background-color] duration-200 hover:border-brand hover:bg-brand-soft active:scale-[0.985]">
      <span className="block text-[18px] font-medium">{title}</span>
      <span className="mt-1 block text-[13.5px] text-muted-foreground">{sub}</span>
    </button>
  );
}

/** The five steps as a row of bars, the look of the sign-in card's two. */
export function StepBars({ step, part }: { step: number; /** 0–1 within the step */ part: number }) {
  return (
    <div className="grid grid-cols-5 gap-1.5" aria-hidden="true">
      {[1, 2, 3, 4, 5].map((n) => (
        <span key={n} className="relative h-[4px] overflow-hidden rounded-full bg-secondary">
          <span className="absolute inset-0 origin-left rounded-full bg-brand transition-transform duration-700 [transition-timing-function:cubic-bezier(0.65,0,0.35,1)]" style={{ transform: `scaleX(${n < step ? 1 : n === step ? part : 0})` }} />
        </span>
      ))}
    </div>
  );
}

export function Quiet({ children, onClick, back }: { children: ReactNode; onClick: () => void; back?: boolean }) {
  return (
    <button type="button" onClick={onClick} className={cn("inline-flex min-h-[44px] items-center gap-1 rounded-full bg-secondary text-[13.5px] font-medium transition-transform active:scale-[0.97]", back ? "pl-2.5 pr-4" : "px-4")}>
      {back ? <ChevronLeft className="h-4 w-4" /> : null}
      {children}
    </button>
  );
}
