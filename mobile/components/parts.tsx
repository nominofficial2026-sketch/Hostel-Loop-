"use client";

import type { ReactNode } from "react";

export function TopBar({ title, sub, left, right }: { title: string; /** one short status line */ sub?: ReactNode; left?: ReactNode; right?: ReactNode }) {
  return (
    <header className="flex items-center shrink-0 justify-between gap-3 pb-3 pt-[max(16px,env(safe-area-inset-top))]">
      {left ?? <span className="h-12 w-12" />}
      <div className="min-w-0 text-center">
        <h1 className="truncate font-display text-[17px] uppercase leading-none">{title}</h1>
        {sub ? <p className="mt-1.5 flex items-center justify-center gap-2 truncate text-[11.5px] text-muted-foreground">{sub}</p> : null}
      </div>
      {right ?? <span className="h-12 w-12" />}
    </header>
  );
}

/** Work links from the server point at the tablet/desktop pages; open the phone version if there is one. */
export function toMobile(href: string): string {
  if (href.startsWith("/laundry") && !href.startsWith("/laundry/")) return `/m${href}`;
  if (/^\/parcels\/[^?]/.test(href)) return `/m${href}`;
  if (href.startsWith("/parcels?tab=collect")) return "/m/collect";
  if (href.startsWith("/parcels?tab=room")) return "/m/parcels";
  if (href === "/account") return "/m/profile";
  if (href === "/parcels") return "/m/register";
  return href;
}
