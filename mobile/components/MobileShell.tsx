"use client";

import { Avatar } from "@/components/brand/Avatar";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useState, type ReactNode } from "react";
import { motion } from "motion/react";
import { Camera, ChevronRight, Ellipsis, House, LogOut, Package, Shirt } from "lucide-react";
import { useSession } from "@/components/providers/SessionProvider";
import { FirstRunGate } from "@/components/shell/FirstRunGate";
import { LayerSheet, originOf, type Origin } from "@/components/ui/LayerSheet";
import { NAV } from "@/lib/shared/permissions";
import { cn } from "@/lib/utils";

/** Phone frame: the page (exactly one screen high; only lists scroll, inside their own panel), and a dark bottom bar with the camera raised in the middle. */
export function MobileShell({ children }: { children: ReactNode }) {
  const { me, t, can, look, signOut } = useSession();
  const path = usePathname();
  // "More" remembers the page it was opened on, so moving to another page closes it.
  const [more, setMore] = useState<{ at: string; origin: Origin } | null>(null);
  const closeMore = useCallback(() => setMore(null), []);
  const quick = can("parcel.register") ? "/m/register" : can("laundry.intake") ? "/m/laundry" : null;
  const immersive = /^\/m\/parcels\/.+/.test(path); // parcel details has its own action bar

  const tab = (href: string, label: string, Icon: typeof House) => {
    const active = path === href || path.startsWith(`${href}/`);
    return (
      <Link key={href} href={href} aria-current={active ? "page" : undefined} className={cn("relative flex h-14 flex-1 flex-col items-center justify-center gap-1 text-[11px]", active ? "text-white" : "text-white/70")}>
        <Icon className="h-[22px] w-[22px]" strokeWidth={active ? 2.2 : 1.8} aria-hidden="true" />
        {label}
        {active ? <motion.span layoutId="m-tab" className="absolute -bottom-1 h-1 w-6 rounded-full bg-[#8d8bff]" transition={{ type: "spring", duration: 0.45, bounce: 0.25 }} /> : null}
      </Link>
    );
  };

  return (
    <FirstRunGate>
      <main id="main-content" className={cn("m-fit mx-auto flex h-dvh w-full max-w-[480px] flex-col overflow-hidden px-4", !immersive && "pb-[calc(80px+max(14px,env(safe-area-inset-bottom)))]")}>
        {children}
      </main>

      {immersive ? null : (
        <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-40 mx-auto flex max-w-[480px] items-center rounded-t-[28px] bg-[#1d1d1d] px-2 pb-[max(14px,env(safe-area-inset-bottom))] pt-3">
          {tab("/m/home", t("m.home"), House)}
          {can("laundry.intake", "laundry.return") ? tab("/m/laundry", t("nav.laundry"), Shirt) : null}
          {quick ? (
            <Link href={quick} aria-label={quick === "/m/register" ? t("parcel.register") : t("dash.actIntake")} className="mx-1 grid h-[62px] w-[62px] shrink-0 place-items-center rounded-[22px] bg-brand text-white transition-transform active:scale-95">
              <Camera className="h-7 w-7" strokeWidth={1.8} aria-hidden="true" />
            </Link>
          ) : null}
          {can("parcel.view") ? tab("/m/parcels", t("nav.parcels"), Package) : null}
          <button type="button" onClick={(e) => setMore({ at: path, origin: originOf(e) })} className="flex h-14 flex-1 flex-col items-center justify-center gap-1 text-[11px] text-white/70">
            <Ellipsis className="h-[22px] w-[22px]" aria-hidden="true" />
            {t("m.more")}
          </button>
        </nav>
      )}

      <LayerSheet open={more?.at === path} origin={more?.origin ?? null} onBack={closeMore} title={t("m.more")}>
        <div className="mx-auto w-full max-w-[480px] space-y-6 px-4 pb-10">
          <Link href="/m/profile" onClick={closeMore} className="flex items-center gap-4 rounded-[24px] border border-border bg-card p-4 transition-transform active:scale-[0.98]">
            <Avatar name={me.name} picture={look.picture} className="h-14 w-14 text-[18px]" />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-display text-[19px] uppercase leading-tight">{me.name}</span>
              <span className="mt-0.5 block truncate text-[13px] text-muted-foreground">{t("header.account")} · {me.roleLabel}</span>
            </span>
            <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          </Link>
          <ul className="overflow-hidden rounded-[24px] border border-border bg-card">
            {NAV.filter((n) => can(...n.any) && !["/dashboard", "/laundry", "/parcels"].includes(n.href)).map((n) => (
              <li key={n.href} className="border-b border-border last:border-0">
                <Link href={n.href} className="flex h-14 items-center justify-between px-4 text-[14px]">
                  {t(n.key)} <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
          <button type="button" onClick={() => void signOut("manual")} className="flex h-14 w-full items-center justify-center gap-2 rounded-full bg-primary text-[14px] font-medium text-primary-foreground transition-transform active:scale-[0.98]">
            <LogOut className="h-5 w-5" aria-hidden="true" /> {t("header.signOut")}
          </button>
        </div>
      </LayerSheet>
    </FirstRunGate>
  );
}
