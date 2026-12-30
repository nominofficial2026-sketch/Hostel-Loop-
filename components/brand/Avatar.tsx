"use client";

import { Bird, BookOpen, Flower2, Leaf, Mountain, Star, Sun, type LucideIcon } from "lucide-react";
import type { Look } from "@/lib/shared/look";
import { cn } from "@/lib/utils";

const ICONS: Partial<Record<Look["picture"], LucideIcon>> = { flower: Flower2, sun: Sun, leaf: Leaf, bird: Bird, book: BookOpen, star: Star, mountain: Mountain };

export const initials = (name: string) => name.trim().split(/\s+/).map((p) => Array.from(p)[0] ?? "").slice(0, 2).join("").toUpperCase();

/** The person's picture: their initials or the symbol they chose, on their theme colour. */
export function Avatar({ name, picture, className }: { name: string; picture: Look["picture"]; className?: string }) {
  const Icon = ICONS[picture];
  return (
    <span className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand text-[15px] font-medium text-brand-foreground", className)} aria-hidden="true">
      {Icon ? <Icon className="h-1/2 w-1/2" strokeWidth={1.7} /> : initials(name)}
    </span>
  );
}
