"use client";

import Link from "next/link";
import type { MouseEvent, ReactNode, Ref } from "react";
import { CheckCircle2, CircleHelp, HandHelping, Layers, PackagePlus, Truck, Warehouse, type LucideIcon } from "lucide-react";
import CountUp from "@/components/reactbits/CountUp";
import { useSession } from "@/components/providers/SessionProvider";
import { ParcelPhoto } from "@/components/features/common";
import { type ParcelRow } from "./types";
import { relative } from "@/lib/client/format";
import { cn } from "@/lib/utils";

/**
 * Work pieces made to be understood without reading: a picture, one number, one short word.
 * Rule of thumb for every worker screen: one job at a time, photos before IDs, blue = "do this".
 */

/** One job. Blue when something is waiting for you, quiet when there is nothing to do. */
export function JobTile({ title, count, icon: Icon, onClick, i = 0 }: { title: string; count: number; icon: LucideIcon; onClick: (e: MouseEvent<HTMLButtonElement>) => void; i?: number }) {
  const live = count > 0;
  return (
    <button type="button" onClick={onClick} style={{ animationDelay: `${i * 70}ms` }} className={cn("stage-in group flex min-h-[132px] items-center justify-between gap-4 rounded-[28px] p-5 text-left transition-transform duration-200 active:scale-[0.98] md:min-h-[248px] md:flex-col md:items-stretch md:p-6", live ? "pixel-blue text-white" : "border border-border bg-card")}>
      <span className="flex min-w-0 items-center gap-4 md:justify-between">
        <span className={cn("grid h-16 w-16 shrink-0 place-items-center rounded-full transition-transform duration-300 group-hover:scale-105 md:h-[76px] md:w-[76px]", live ? "bg-white text-brand" : "bg-secondary text-muted-foreground")}><Icon className="h-8 w-8 md:h-9 md:w-9" strokeWidth={1.6} aria-hidden="true" /></span>
        <span className="font-display text-[19px] md:text-[26px] uppercase leading-[1.05] md:hidden">{title}</span>
        <span className={cn("hidden font-display text-[88px] leading-none md:block", !live && "text-border-strong")}><CountUp to={count} duration={0.7} /></span>
      </span>
      <span className="hidden font-display text-[21px] md:text-[30px] uppercase leading-[1.05] md:block">{title}</span>
      <span className={cn("font-display text-[34px] leading-none md:hidden", !live && "text-border-strong")}><CountUp to={count} duration={0.7} /></span>
    </button>
  );
}

/** A parcel as its photo. Tapping either opens it (`href`) or picks it (`onPick`, with a big tick). */
export function ParcelTile({ p, href, onPick, on, title, note, action, i = 0 }: { p: ParcelRow; title?: string; href?: string; onPick?: () => void; on?: boolean; note?: ReactNode; action?: ReactNode; i?: number }) {
  const body = (
    <>
      <span className="relative block aspect-[4/3] overflow-hidden rounded-[20px]">
        <ParcelPhoto parcelId={p.parcel_id} className="h-full w-full !rounded-none" />
        {onPick ? (
          <span className={cn("absolute right-3 top-3 grid h-12 w-12 place-items-center rounded-full border-2 transition-[transform,background-color] duration-200", on ? "scale-100 border-white bg-brand text-white" : "scale-90 border-white bg-black/25 text-transparent")}>
            <CheckCircle2 className="h-7 w-7" aria-hidden="true" />
          </span>
        ) : null}
      </span>
      <span className="block px-1.5 pb-1 pt-3">
        <span className="block truncate font-display text-[19px] md:text-[26px] leading-none">{title ?? (p.unidentified ? `“${p.label_text}”` : p.recipient_member_id)}</span>
        <span className="mt-1.5 block truncate text-[14px] text-muted-foreground">{note ?? relative(p.received_at)}</span>
      </span>
    </>
  );
  const cls = cn("block w-full rounded-[28px] border-2 bg-card p-2 text-left transition-[transform,border-color] duration-200 active:scale-[0.98]", on ? "border-brand" : "border-transparent");
  return (
    <li className="stage-in" style={{ animationDelay: `${Math.min(i, 9) * 40}ms` }}>
      {onPick ? <button type="button" aria-pressed={!!on} aria-label={`${p.recipient_member_id || p.label_text} ${p.parcel_id}`} onClick={onPick} className={cls}>{body}</button> : <Link href={href ?? "#"} className={cls}>{body}</Link>}
      {action ? <div className="mt-2">{action}</div> : null}
    </li>
  );
}

export const tileGrid = "grid grid-cols-2 gap-2.5 md:grid-cols-3 md:gap-4 xl:grid-cols-4 min-[1700px]:grid-cols-5";

/** Nothing to do: a calm picture and a few words, never an empty form. */
export function AllClear({ children, icon: Icon = CheckCircle2 }: { children: ReactNode; icon?: LucideIcon }) {
  return (
    <div className="stage-in grid min-h-[240px] xl:flex-1 place-items-center rounded-[28px] border border-dashed border-border-strong p-8 text-center">
      <span>
        <span className="mx-auto grid h-20 w-20 place-items-center rounded-full bg-success-soft text-success"><Icon className="h-10 w-10" strokeWidth={1.5} aria-hidden="true" /></span>
        <span className="mt-4 block text-[15px] md:text-[18px]">{children}</span>
      </span>
    </div>
  );
}

/* ---------------------------------------------------- Where parcels are, as six picture tiles */
export type Queue = "at_gate" | "in_transit" | "awaiting_window" | "needs_release" | "ready" | "handover_pending" | "with_staff" | "unidentified" | "photo_needed" | "collected_recent";
export type Group = "all" | "gate" | "way" | "room" | "ready" | "help" | "done";
export type Queues = Record<Queue, ParcelRow[]>;
export const GROUPS: Array<{ id: Group; label: string; icon: LucideIcon; queues: Queue[] }> = [
  { id: "all", label: "m.all", icon: Layers, queues: ["at_gate", "in_transit", "awaiting_window", "needs_release", "ready", "handover_pending", "with_staff", "unidentified", "photo_needed"] },
  { id: "gate", label: "m.atGate", icon: PackagePlus, queues: ["at_gate"] },
  { id: "way", label: "m.onWay", icon: Truck, queues: ["in_transit"] },
  { id: "room", label: "m.inRoom", icon: Warehouse, queues: ["awaiting_window", "handover_pending", "with_staff"] },
  { id: "ready", label: "m.ready", icon: HandHelping, queues: ["ready"] },
  { id: "help", label: "m.needsHelp", icon: CircleHelp, queues: ["unidentified", "photo_needed", "needs_release"] },
  { id: "done", label: "stage.collected", icon: CheckCircle2, queues: ["collected_recent"] },
];

/** A parcel can sit in two queues (at the gate *and* missing its photo): count it once. */
export const rowsOf = (data: Queues | undefined | null, g: Group) =>
  [...new Map(GROUPS.find((x) => x.id === g)!.queues.flatMap((k) => data?.[k] ?? []).map((p) => [p.parcel_id, p])).values()].sort((a, b) => b.received_at.localeCompare(a.received_at));

export function GroupTiles({ show, data, value, onChange, className }: { show: Group[]; data: Queues | undefined | null; value: Group; onChange: (g: Group) => void; className?: string }) {
  const { t } = useSession();
  return (
    <div role="tablist" className={cn("grid shrink-0 grid-cols-3 gap-2 md:gap-3 lg:grid-cols-6", className)}>
      {GROUPS.filter((g) => show.includes(g.id)).map((g) => {
        const on = g.id === value;
        const n = rowsOf(data, g.id).length;
        return (
          <button key={g.id} type="button" role="tab" aria-selected={on} onClick={() => onChange(g.id)} className={cn("flex h-[clamp(62px,9.4dvh,82px)] flex-col justify-between rounded-[20px] px-3 py-2.5 text-left text-[13px] leading-none transition-[background-color,transform] duration-200 active:scale-[0.97] md:h-[124px] md:rounded-[24px] md:p-4 md:text-[16px]", on ? "bg-brand text-brand-foreground" : "border border-border bg-card")}>
            <span className="flex items-center justify-between">
              <g.icon className="h-[22px] w-[22px] md:h-8 md:w-8" strokeWidth={1.6} aria-hidden="true" />
              <span className={cn("font-display text-[18px] leading-none md:text-[40px]", !on && n === 0 && "text-border-strong", !on && g.id === "help" && n > 0 && "text-warning")}>{data ? n : "–"}</span>
            </span>
            <span className="truncate pb-0.5">{t(g.label)}</span>
          </button>
        );
      })}
    </div>
  );
}

/** What is being typed, as large as it gets. Grey for "who", blue for "how many". */
export function BigEntry({ id, label, value, onChange, onEnter, placeholder, note, blue, bad, inputRef, numeric, className }: { id: string; label: string; value: string; onChange: (v: string) => void; onEnter?: () => void; placeholder: string; note?: ReactNode; blue?: boolean; bad?: boolean; inputRef?: Ref<HTMLInputElement>; numeric?: boolean; className?: string }) {
  return (
    <div className={cn("flex min-h-[176px] [@media(max-height:860px)]:min-h-[132px] flex-col justify-center overflow-hidden rounded-[28px] px-6 py-4 transition-shadow duration-200", blue ? "pixel-blue text-white" : "border border-border bg-card focus-within:shadow-[inset_0_0_0_2px_var(--brand)]", className)}>
      <label htmlFor={id} className={cn("text-[14px] md:text-[16px]", !blue && "text-muted-foreground")}>{label}</label>
      <input id={id} ref={inputRef} value={value} inputMode={numeric ? "numeric" : "text"} autoComplete="off" placeholder={placeholder} onChange={(e) => onChange(e.target.value.toUpperCase())} onKeyDown={(e) => { if (e.key === "Enter" && onEnter) { e.preventDefault(); onEnter(); } }} className={cn("w-full bg-transparent font-display text-[40px] leading-[1.1] md:text-[clamp(52px,7.6dvh,72px)] xl:text-[clamp(56px,9.5dvh,120px)] outline-none focus-visible:outline-none", blue ? "placeholder:text-white/40" : "placeholder:text-border-strong")} />
      <p className={cn("min-h-6 truncate text-[14px] md:text-[16px]", bad ? "text-destructive" : !blue && "text-muted-foreground")}>{note}</p>
    </div>
  );
}
