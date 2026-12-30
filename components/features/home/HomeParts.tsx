"use client";

import Link from "next/link";
import { ArrowRight, Check, Plus, X } from "lucide-react";
import type { MouseEvent, ReactNode } from "react";
import CountUp from "@/components/reactbits/CountUp";
import { LaundryGlyph, ParcelGlyph } from "@/components/brand/RoleGlyphs";
import { ActionPanel } from "@/components/brand/Notation";
import { Segmented } from "@/components/ui/primitives";
import { useSession } from "@/components/providers/SessionProvider";
import { clock12, formatDate } from "@/lib/client/format";
import { cn } from "@/lib/utils";
import { ArcGauge } from "./ArcGauge";
import type { Area, HomeData } from "./useHome";

/** The pieces of Home. Phone, tablet and desktop use these same ones, so they cannot drift apart. */

/** Rounded-square icon button (48px, thumb-sized). */
export const squareButton = "relative grid h-12 w-12 shrink-0 place-items-center rounded-[16px] border border-border bg-card text-foreground transition-transform active:scale-95";

/** Things rise in one after another, the same movement as the rest of Hostel Loop. */
export function Rise({ i = 0, className, children }: { i?: number; className?: string; children: ReactNode }) {
  return (
    <div className={cn("stage-in", className)} style={{ animationDelay: `${i * 70}ms` }}>
      {children}
    </div>
  );
}

export function HomeGauge({ gauge, today }: { gauge: { done: number; total: number; label: string }; today: string }) {
  const { t } = useSession();
  return (
    <ArcGauge done={gauge.done} total={gauge.total} label={`${gauge.done} / ${gauge.total} ${gauge.label}`}>
      <span className="text-[13px] text-muted-foreground [@media(max-height:740px)]:hidden md:!hidden">{formatDate(today)}</span>
      <span className="mt-1 font-display text-[34px] leading-none [@media(max-height:740px)]:text-[28px] md:!text-[56px]"><CountUp to={gauge.done} duration={0.9} /></span>
      <span className="mt-1.5 text-[12.5px] [@media(max-height:740px)]:text-[11.5px] md:!text-[14px]">{gauge.label}</span>
      <span className="mt-0.5 text-[12px] text-brand md:text-[13px]">{gauge.total > gauge.done ? `${gauge.total - gauge.done} ${t("m.left")}` : gauge.total ? t("m.allDone") : t("m.nothingDue")}</span>
    </ArcGauge>
  );
}

export function StartButton({ onClick, className }: { onClick: (e: MouseEvent<HTMLButtonElement>) => void; className?: string }) {
  const { t } = useSession();
  return (
    <button type="button" onClick={onClick} className={cn("flex h-[76px] w-full items-center justify-center gap-3 rounded-full bg-primary text-[17px] md:text-[20px] font-medium text-primary-foreground transition-transform active:scale-[0.985]", className)}>
      <Plus className="h-5 w-5" aria-hidden="true" /> {t("dash.start")}
    </button>
  );
}

export function StartList({ actions }: { actions: Array<{ href: string; title: string; caption: string }> }) {
  return (
    <div className="mx-auto grid max-w-[480px] gap-3 px-4 pb-10 md:max-w-[960px] md:grid-cols-2 md:gap-4">
      {actions.map((a, i) => (
        <Rise key={a.href} i={i}>
          <ActionPanel href={a.href} title={a.title} caption={a.caption} className="!min-h-[116px] !rounded-[24px] md:!min-h-[168px]" />
        </Rise>
      ))}
    </div>
  );
}

function WorkCard({ href, title, sub, value, art, facts }: { href: string; title: string; sub: string; value: number; art: ReactNode; facts: Array<{ label: string; value: number; warn?: boolean }> }) {
  return (
    <Link href={href} className="group flex h-full flex-col justify-between rounded-[24px] border border-border bg-card p-4 transition-[transform,border-color] duration-200 hover:border-border-strong active:scale-[0.985] md:p-5">
      <span className="flex items-center gap-3">
        <span className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-brand-soft text-brand">{art}</span>
        <span className="min-w-0 flex-1">
          <span className="block font-display text-[18px] uppercase leading-none md:text-[24px]">{title}</span>
          <span className="mt-1.5 block truncate text-[13px] text-muted-foreground md:whitespace-normal">{sub}</span>
        </span>
        <span className="font-display text-[30px] leading-none md:text-[48px]"><CountUp to={value} duration={0.8} /></span>
      </span>
      <span className="mt-4 flex items-end justify-between border-t border-border pt-3 md:mt-6 md:pt-4">
        <span className="flex gap-6">
          {facts.map((f) => (
            <span key={f.label}>
              <span className="block text-[13px] text-muted-foreground">{f.label}</span>
              <span className={cn("num mt-0.5 block text-[17px] font-medium md:text-[20px]", f.warn && f.value > 0 && "text-warning")}>{f.value}</span>
            </span>
          ))}
        </span>
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-secondary transition-colors duration-200 group-hover:bg-brand group-hover:text-brand-foreground"><ArrowRight className="h-4 w-4" aria-hidden="true" /></span>
      </span>
    </Link>
  );
}

export function LaundryCard({ laundry, href }: { laundry: NonNullable<HomeData["laundry"]>; href: string }) {
  const { t } = useSession();
  return <WorkCard href={href} title={t("nav.laundry")} sub={t("m.takenIn")} value={laundry.intakeToday} art={<LaundryGlyph size={34} />} facts={[{ label: t("m.back"), value: laundry.returnToday }, { label: t("m.stillOut"), value: laundry.outstandingQty, warn: true }]} />;
}

export function ParcelCard({ data, href }: { data: HomeData; href: string }) {
  const { t } = useSession();
  const p = data.parcels;
  if (!p) return null;
  const { start, end } = data.collectionWindow;
  return <WorkCard href={href} title={t("nav.parcels")} sub={start ? `${t("dash.collection")} ${clock12(start)} – ${clock12(end)}` : t("m.receivedToday")} value={p.receivedToday} art={<ParcelGlyph size={34} delay={0.2} />} facts={[{ label: t("m.atGate"), value: p.at_gate, warn: true }, { label: t("m.ready"), value: p.ready }, { label: t("m.older"), value: p.pendingPrevious, warn: true }]} />;
}

export function TaskList({ tasks, link = (h) => h }: { tasks: HomeData["tasks"]; link?: (href: string) => string }) {
  const { t } = useSession();
  if (!tasks.length) return <p className="rounded-[20px] border border-dashed border-border-strong px-4 py-6 text-center text-[15px]">{t("dash.nothingPending")}</p>;
  return (
    <ul className="space-y-2">
      {tasks.slice(0, 6).map((x, i) => (
        <li key={`${x.kind}-${x.href}-${x.at}`}>
          <Rise i={4 + i}>
            <Link href={link(x.href)} className="flex min-h-[64px] items-center gap-3 rounded-[20px] border border-border bg-card px-4 py-3 transition-colors hover:border-border-strong">
              <span className={cn("h-2 w-2 shrink-0 rounded-full", x.tone === "danger" ? "bg-destructive" : x.tone === "warn" ? "bg-warning" : "bg-brand")} aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] leading-snug">{x.title}</span>
                <span className="block truncate text-[13px] text-muted-foreground">{x.detail}</span>
              </span>
              <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            </Link>
          </Rise>
        </li>
      ))}
    </ul>
  );
}

/** Laundry | Parcels: two separate dashboards for someone who does both jobs. */
export function AreaSwitch({ value, onChange, full }: { value: Area; onChange: (a: Area) => void; full?: boolean }) {
  const { t } = useSession();
  return <Segmented size="lg" full={full} label={t("home.which")} value={value} onChange={onChange} options={[{ value: "laundry", label: t("nav.laundry") }, { value: "parcels", label: t("nav.parcels") }]} />;
}

function NameRows({ empty, rows }: { empty: string; rows: Array<{ key: string; href: string; id: string; note: string; right: ReactNode; bad?: boolean }> }) {
  if (!rows.length) return <p className="rounded-[20px] border border-dashed border-border-strong px-4 py-6 text-center text-[15px]">{empty}</p>;
  return (
    <ul className="overflow-hidden rounded-[24px] border border-border bg-card">
      {rows.map((r) => (
        <li key={r.key} className="border-b border-border last:border-0">
          <Link href={r.href} className="flex min-h-[64px] items-center gap-4 px-5 py-2.5 transition-colors hover:bg-muted">
            <span className="min-w-0 flex-1">
              <span className="block font-display text-[20px] leading-none">{r.id}</span>
              <span className="mt-1.5 block truncate text-[13px] text-muted-foreground">{r.note}</span>
            </span>
            <span className={cn("shrink-0 text-[15px] font-medium", r.bad && "font-display text-[26px] leading-none text-destructive")}>{r.right}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Whose clothes are missing, and how many. */
export function MissingList({ missing }: { missing: NonNullable<HomeData["missing"]> }) {
  const { t } = useSession();
  return <NameRows empty={t("home.noMissing")} rows={missing.rows.map((r) => ({ key: r.id, href: "/laundry/lost", id: r.member_id, note: `${t("common.room")} ${r.room}`, right: r.count, bad: true }))} />;
}

/** Parcels a student can take now, with the code written on the box. */
export function WaitingList({ waiting }: { waiting: NonNullable<HomeData["waiting"]> }) {
  const { t } = useSession();
  return <NameRows empty={t("home.noWaiting")} rows={waiting.map((r) => ({ key: r.parcel_id, href: `/parcels/${encodeURIComponent(r.parcel_id)}`, id: r.member_id, note: [r.name, r.room && `${t("common.room")} ${r.room}`].filter(Boolean).join(" · "), right: r.parcel_id }))} />;
}

/** For managers: each line is one rule the saved records must obey. Green agrees; red names the records to look at. */
export function RecordChecks({ checks }: { checks: NonNullable<HomeData["checks"]> }) {
  const { t } = useSession();
  return (
    <ul className="grid overflow-hidden rounded-[24px] border border-border bg-card md:grid-cols-2">
      {checks.map((c) => (
        <li key={`${c.area}.${c.key}`} className="flex min-h-[60px] items-center gap-3.5 border-b border-border px-5 py-3">
          <span className={cn("grid h-8 w-8 shrink-0 place-items-center rounded-full", c.count ? "bg-danger-soft text-destructive" : "bg-success-soft text-success")}>{c.count ? <X className="h-4 w-4" aria-hidden="true" /> : <Check className="h-4 w-4" aria-hidden="true" />}</span>
          <span className="min-w-0 text-[14px] leading-snug">
            {t(`check.${c.area}.${c.key}`)}
            {c.count ? <span className="block text-destructive">{c.count} · {c.examples.join(", ")}</span> : null}
          </span>
        </li>
      ))}
    </ul>
  );
}
