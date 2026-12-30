"use client";

import Link from "next/link";
import { useCallback, useState, type ReactNode } from "react";
import { ArrowRight, Bell, CalendarDays, type LucideIcon } from "lucide-react";
import CountUp from "@/components/reactbits/CountUp";
import { useSession } from "@/components/providers/SessionProvider";
import { LaundryGlyph, ParcelGlyph } from "@/components/brand/RoleGlyphs";
import { MonthCalendar } from "@/components/brand/MonthCalendar";
import { AreaSwitch, HomeGauge, MissingList, RecordChecks, Rise, squareButton, StartButton, StartList, TaskList, WaitingList } from "@/components/features/home/HomeParts";
import { useHome } from "@/components/features/home/useHome";
import { LayerSheet, originOf, type Origin } from "@/components/ui/LayerSheet";
import { Loading } from "@/components/ui/Loading";
import { LoadError, StaleBanner } from "@/components/features/common";
import { relative } from "@/lib/client/format";
import { cn } from "@/lib/utils";
import { toMobile, TopBar } from "../components/parts";

type Layer = { kind: "calendar" | "alerts" | "start" | "tasks" | "missing" | "waiting" | "checks"; origin: Origin };

/** Laundry is the light tile, parcels the blue one: told apart before a word is read. */
function WorkTile({ href, title, value, art, facts, blue, wide }: { href: string; title: string; value: number; art: ReactNode; facts: Array<{ label: string; value: number }>; blue?: boolean; wide?: boolean }) {
  return (
    <Link href={href} className={cn("stage-in flex min-h-0 flex-col justify-between overflow-hidden rounded-[28px] p-4 transition-transform active:scale-[0.98]", blue ? "pixel-blue text-white" : "border border-border bg-card", wide && "col-span-2")} style={{ animationDelay: blue ? "210ms" : "140ms" }}>
      <span className="flex items-start justify-between">
        <span className={cn("grid h-11 w-11 place-items-center rounded-full", blue ? "bg-white text-brand" : "bg-brand-soft text-brand")}>{art}</span>
        <span className="font-display text-[28px] leading-none"><CountUp to={value} duration={0.8} /></span>
      </span>
      <span>
        <span className="block font-display text-[17px] uppercase leading-none">{title}</span>
        <span className={cn("mt-2 block border-t pt-1.5", blue ? "border-white/40" : "border-border")}>
          {facts.map((f) => (
            <span key={f.label} className="flex items-baseline justify-between gap-2 text-[12.5px] leading-[1.6]">
              <span className={cn("truncate", !blue && "text-muted-foreground")}>{f.label}</span>
              <span className="num font-medium">{f.value}</span>
            </span>
          ))}
        </span>
      </span>
    </Link>
  );
}

/** Everything on one screen; the work list, alerts, calendar and actions open as layers. */
export function MobileHome() {
  const { me, t, can, lang } = useSession();
  const { data, error, stale, at, reload, gauge, actions, sync, area, setArea } = useHome("phone");
  const [layer, setLayer] = useState<Layer | null>(null);
  const close = useCallback(() => setLayer(null), []);

  const square = (kind: Layer["kind"], label: string, Icon: LucideIcon, dot?: boolean) => (
    <button type="button" aria-label={label} onClick={(e) => setLayer({ kind, origin: originOf(e) })} className={squareButton}>
      <Icon className="h-[21px] w-[21px]" strokeWidth={1.8} aria-hidden="true" />
      {dot ? <span className="absolute right-3 top-3 h-2.5 w-2.5 rounded-full border-2 border-card bg-brand" /> : null}
    </button>
  );
  const alerts = data?.notifications ?? [];
  // The second pill answers the first question people ask here: is anything missing, waiting or wrong?
  const wrong = data?.checks?.reduce((n, c) => n + c.count, 0) ?? 0;
  const peek: { kind: "missing" | "waiting" | "checks"; n: number; label: string } | null = data?.checks
    ? { kind: "checks", n: wrong, label: wrong ? t("check.bad") : t("check.good") }
    : data?.missing ? { kind: "missing", n: data.missing.clothes, label: t("home.missing") }
    : data?.waiting ? { kind: "waiting", n: data.parcels?.ready ?? data.waiting.length, label: t("dash.ready") } : null;
  const one = !data?.laundry || !data?.parcels;

  return (
    <>
      <TopBar
        title={t("m.home")}
        sub={<><span className={cn("live-dot", sync.state !== "live" && `live-dot--${sync.state}`)} aria-hidden="true" /> {sync.label}</>}
        left={square("calendar", t("dash.month"), CalendarDays)}
        right={square("alerts", `${t("header.notifications")} (${alerts.length})`, Bell, alerts.length > 0)}
      />
      {area ? <div className="mb-2.5 shrink-0"><AreaSwitch full value={area} onChange={setArea} /></div> : null}
      <StaleBanner stale={stale} at={at} />
      {error && !data ? <LoadError error={error} onRetry={reload} /> : null}
      {!data && !error ? <Loading /> : null}

      {data ? (
        <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <Rise className="shrink-0">
            <section className="rounded-[28px] border border-border bg-card p-3 pt-4">
              {gauge ? <div className="mx-auto mb-3 max-w-[min(310px,36dvh)]"><HomeGauge gauge={gauge} today={data.today} /></div> : null}
              {actions.length ? <StartButton className="h-[clamp(54px,8dvh,72px)]" onClick={(e) => setLayer({ kind: "start", origin: originOf(e) })} /> : null}
            </section>
          </Rise>

          <div className="grid min-h-[156px] flex-1 grid-cols-2 gap-2.5">
            {data.laundry ? <WorkTile wide={one} href={can("laundry.intake", "laundry.return") ? "/m/laundry" : "/laundry/cycles"} title={t("nav.laundry")} value={data.laundry.intakeToday} art={<LaundryGlyph size={27} />} facts={[{ label: t("m.back"), value: data.laundry.returnToday }, { label: t("m.stillOut"), value: data.laundry.outstandingQty }]} /> : null}
            {data.parcels ? <WorkTile blue wide={one} href="/m/parcels" title={t("nav.parcels")} value={data.parcels.receivedToday} art={<ParcelGlyph size={27} delay={0.2} />} facts={[{ label: t("m.atGate"), value: data.parcels.at_gate }, { label: t("m.ready"), value: data.parcels.ready }]} /> : null}
          </div>

          {peek ? (
            <button type="button" onClick={(e) => setLayer({ kind: peek.kind, origin: originOf(e) })} className="stage-in flex h-[clamp(52px,7.4dvh,64px)] shrink-0 items-center gap-3 rounded-full border border-border bg-card pl-2 pr-5 text-left text-[15px] font-medium">
              <span className={cn("num grid h-10 w-10 shrink-0 place-items-center rounded-full text-[14px]", peek.kind === "waiting" ? "bg-brand-soft text-brand" : peek.n ? "bg-danger-soft text-destructive" : "bg-success-soft text-success")}>{peek.kind !== "waiting" && !peek.n ? "✓" : peek.n}</span>
              <span className="flex-1 truncate">{peek.label}</span>
              <ArrowRight className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
            </button>
          ) : null}
          <button type="button" onClick={(e) => setLayer({ kind: "tasks", origin: originOf(e) })} className="stage-in flex h-[clamp(52px,7.4dvh,64px)] shrink-0 items-center gap-3 rounded-full bg-brand-soft pl-2 pr-5 text-left text-[15px] font-medium transition-transform active:scale-[0.985]" style={{ animationDelay: "280ms" }}>
            <span className="num grid h-10 w-10 shrink-0 place-items-center rounded-full bg-brand text-[14px] text-brand-foreground">{data.tasks.length}</span>
            <span className="flex-1 truncate">{t("dash.whatToDo")}</span>
            <ArrowRight className="h-5 w-5 text-brand" aria-hidden="true" />
          </button>
        </div>
      ) : null}

      <LayerSheet open={layer?.kind === "calendar"} origin={layer?.origin ?? null} onBack={close} title={t("dash.month")}>
        <div className="mx-auto h-full max-w-[480px] px-4 pb-[max(20px,env(safe-area-inset-bottom))]">
          <div className="h-full max-h-[620px] overflow-hidden rounded-[28px] border border-border bg-card"><MonthCalendar timeZone={me.branch.timeZone} lang={lang} /></div>
        </div>
      </LayerSheet>
      <LayerSheet open={layer?.kind === "tasks"} origin={layer?.origin ?? null} onBack={close} title={t("dash.whatToDo")}>
        <div className="mx-auto max-w-[480px] px-4 pb-10"><TaskList tasks={data?.tasks ?? []} link={toMobile} /></div>
      </LayerSheet>
      <LayerSheet open={!!peek && layer?.kind === peek.kind} origin={layer?.origin ?? null} onBack={close} title={peek?.kind === "checks" ? t("check.title") : peek?.label ?? ""}>
        <div className="mx-auto max-w-[480px] px-4 pb-10">
          {peek?.kind === "missing" && data?.missing ? <MissingList missing={data.missing} /> : null}
          {peek?.kind === "waiting" && data?.waiting ? <WaitingList waiting={data.waiting} /> : null}
          {peek?.kind === "checks" && data?.checks ? <RecordChecks checks={data.checks} /> : null}
        </div>
      </LayerSheet>
      <LayerSheet open={layer?.kind === "alerts"} origin={layer?.origin ?? null} onBack={close} title={t("header.notifications")}>
        <ul className="mx-auto max-w-[480px] space-y-2 px-4 pb-10">
          {alerts.length === 0 ? <li className="py-10 text-center text-[15px] text-muted-foreground">{t("header.noAlerts")}</li> : null}
          {alerts.map((n) => (
            <li key={n.id} className="rounded-[20px] border border-border bg-card px-4 py-3.5">
              <p className="text-[15px] font-medium">{n.title}</p>
              <p className="mt-1 text-[14px] leading-[1.5] text-muted-foreground">{n.body}</p>
              <p className="t-meta mt-2">{relative(n.created_at)}</p>
            </li>
          ))}
        </ul>
      </LayerSheet>
      <LayerSheet open={layer?.kind === "start"} origin={layer?.origin ?? null} onBack={close} title={t("dash.start")}>
        <StartList actions={actions} />
      </LayerSheet>
    </>
  );
}
