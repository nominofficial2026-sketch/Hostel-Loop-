"use client";

import { usePathname } from "next/navigation";

/** True inside the phone app (/m/…): work screens then use their one-screen layout. */
export function usePhone(): boolean {
  return usePathname().startsWith("/m/");
}
