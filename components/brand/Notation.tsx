import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Live rail: a truthful status dot, a mono label, a fine rule, and a short note at the right. */
export function LiveRail({ label, right, state = "live", className }: { label: string; right?: ReactNode; state?: "live" | "off" | "warn" | "bad"; className?: string }) {
  return (
    <div className={cn("flex items-center gap-4", className)}>
      <span className={cn("live-dot", state !== "live" && `live-dot--${state}`)} aria-hidden="true" />
      <span className="t-cap min-w-0 truncate !text-foreground">{label}</span>
      <span className="h-px min-w-6 flex-1 bg-border" aria-hidden="true" />
      {right ? <span className="t-meta hidden shrink-0 sm:inline">{right}</span> : null}
    </div>
  );
}

/** Action panel: ivory, hairline edge, mono index, uppercase title. No colour, no decoration. */
export function ActionPanel({ href, title, caption, className }: { href: string; title: string; caption: string; className?: string }) {
  return (
    <Link
      href={href}
      className={cn(
        "group flex min-h-[148px] flex-col justify-between rounded-[9.5px] border border-border bg-card p-5 transition-[border-color,background-color] duration-200 hover:border-border-strong hover:bg-[color-mix(in_srgb,var(--card)_70%,white)] sm:min-h-[176px] sm:p-6",
        className,
      )}
    >
      <span className="flex justify-end">
        <ArrowUpRight className="h-5 w-5 text-faint transition-[transform,color] duration-300 [transition-timing-function:cubic-bezier(0.165,0.84,0.44,1)] group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-brand" strokeWidth={1.5} aria-hidden="true" />
      </span>
      <span>
        <span className="block font-display text-[1.6rem] uppercase leading-[1.02]">{title}</span>
        <span className="mt-2 block text-[13px] leading-[1.4] text-muted-foreground">{caption}</span>
      </span>
    </Link>
  );
}
