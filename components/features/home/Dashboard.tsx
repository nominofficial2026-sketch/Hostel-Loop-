"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import { ArrowRight, CalendarDays } from "lucide-react";
import { useSession } from "@/components/providers/SessionProvider";
import BlurText from "@/components/reactbits/BlurText";
import { LiveRail } from "@/components/brand/Notation";
import { MonthCalendar } from "@/components/brand/MonthCalendar";
import { AreaSwitch, HomeGauge, LaundryCard, MissingList, ParcelCard, RecordChecks, Rise, squareButton, StartButton, StartList, TaskList, WaitingList } from "./HomeParts";
import { useHome } from "./useHome";
import { LayerSheet, originOf, type Origin } from "@/components/ui/LayerSheet";
import { Loading } from "@/components/ui/Loading";
import { actionLabel, clock12, formatDate, relative } from "@/lib/client/format";
import { greetingName } from "@/lib/shared/look";
import { cn } from "@/lib/utils";
import { LoadError, StaleBanner } from "@/components/features/common";

function greetingKey(): string {
  const h = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "numeric", hourCycle: "h23" }).format(new Date()));
  return h < 12 ? "dash.morning" : h < 17 ? "dash.afternoon" : "dash.evening";
}

function Heading({ title, href, label }: { title: string; href: string; label: string }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-4">
      <h2 className="font-display text-[18px] md:text-[24px] uppercase leading-none">{title}</h2>
      <Link href={href} className="inline-flex h-10 items-center gap-2 rounded-full bg-secondary px-4 text-[13px] font-medium transition-colors hover:bg-foreground hover:text-background">
        {label} <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
      </Link>
    </div>
  );
}

/**
 * Home on tablet and desktop: the phone's Home laid out wide. Today's progress and Start work
 * on the left, laundry and parcels beside it, the collection time in blue. On a tablet held
 * sideways all of that fits one screen; the work list and latest activity follow.
 */
export function Dashboard() {
  const { me, t, lang } = useSession();
  const { data, error, stale, at, reload, gauge, actions, sync, area, setArea } = useHome("wide");
  const [layer, setLayer] = useState<{ kind: "calendar" | "start"; origin: Origin } | null>(null);
  const close = useCallback(() => setLayer(null), []);

  if (!data) return error ? <LoadError error={error} onRetry={reload} /> : <Loading />;

  const { start, end } = data.collectionWindow;
  const one = !data.laundry || !data.parcels;

  return (
    <div className="fill">
      <header className="mb-6 flex items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="mb-2 text-[14px] text-muted-foreground">{formatDate(data.today)} · {me.roleLabel}</p>
          <BlurText as="h1" text={`${t(greetingKey())}, ${greetingName(me.name)}`} animateBy="words" delay={90} stepDuration={0.42} blur={8} distance={18} trigger="load" className="font-display text-[clamp(2.2rem,1.5rem+2.6vw,3.75rem)] uppercase leading-none" />
        </div>
        <div className="flex items-center gap-3">
        {area ? <AreaSwitch value={area} onChange={setArea} /> : null}
        <button type="button" aria-label={t("dash.month")} onClick={(e) => setLayer({ kind: "calendar", origin: originOf(e) })} className={cn(squareButton, "md:h-14 md:w-14")}>
          <CalendarDays className="h-[22px] w-[22px]" strokeWidth={1.8} aria-hidden="true" />
        </button>
        </div>
      </header>
      <StaleBanner stale={stale} at={at} />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-12 xl:flex-1 min-[1500px]:grid-rows-[1fr_auto_auto]">
        <Rise className="md:col-span-2 lg:col-span-5 min-[1500px]:!col-span-4">
          <section className="flex h-full flex-col justify-between gap-6 rounded-[28px] border border-border bg-card p-5 md:flex-row md:items-center md:p-6 lg:flex-col lg:items-stretch" aria-label={t("dash.today")}>
            {gauge ? <div className="w-full"><HomeGauge gauge={gauge} today={data.today} /></div> : null}
            <div className="w-full space-y-4">
              {actions.length ? <StartButton onClick={(e) => setLayer({ kind: "start", origin: originOf(e) })} /> : null}
              <LiveRail state={sync.state} label={sync.label} />
            </div>
          </section>
        </Rise>

        <div className="grid gap-4 md:col-span-2 md:grid-cols-2 lg:col-span-7 min-[1500px]:!col-span-5">
          {data.laundry ? <Rise i={1} className={cn(one && "md:col-span-2")}><LaundryCard laundry={data.laundry} href="/laundry" /></Rise> : null}
          {data.parcels ? <Rise i={2} className={cn(one && "md:col-span-2")}><ParcelCard data={data} href="/parcels" /></Rise> : null}
          <Rise i={3} className="md:col-span-2">
            {/* The day's one fixed time, on the same blue pixels as the sign-in page. */}
            <section className="pixel-blue flex h-full min-h-[168px] flex-col justify-between gap-6 rounded-[24px] p-5 text-white md:p-6">
              <p className="text-[15px]">{start ? t("dash.collectionToday") : t("dash.laundryRound")}</p>
              <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
                {start ? <p className="font-display text-[clamp(2.4rem,1.8rem+2vw,3.6rem)] uppercase leading-none">{clock12(start)} – {clock12(end)}</p> : null}
                {data.laundry ? <p className="max-w-[30ch] text-[14px] leading-[1.45]">{start ? `${t("dash.laundryRound")} ` : ""}{data.laundry.openCycles ? t("dash.roundOpen") : t("dash.roundNone")}</p> : null}
              </div>
            </section>
          </Rise>
        </div>

        <div className="mt-6 grid gap-x-4 gap-y-6 md:col-span-2 lg:col-span-12 min-[1500px]:!col-span-9 min-[1500px]:mt-3 lg:grid-cols-2">
          {data.missing ? <section className={cn(!data.waiting && "lg:col-span-2")}><Heading title={`${t("home.missing")} · ${data.missing.clothes}`} href="/laundry/lost" label={t("home.seeAll")} /><MissingList missing={data.missing} /></section> : null}
          {data.waiting ? <section className={cn(!data.missing && "lg:col-span-2")}><Heading title={t("dash.ready")} href="/parcels?tab=room" label={t("home.seeAll")} /><WaitingList waiting={data.waiting} /></section> : null}
          {data.checks ? <section className="lg:col-span-2"><Heading title={t("check.title")} href="/admin/reports" label={t("nav.reports")} /><RecordChecks checks={data.checks} /></section> : null}
        </div>

        <section className="mt-6 md:col-span-2 lg:col-span-7 min-[1500px]:!col-span-9 min-[1500px]:mt-3" aria-label={t("dash.whatToDo")}>
          <Heading title={t("dash.whatToDo")} href="/pending" label={t("nav.pending")} />
          <TaskList tasks={data.tasks} />
        </section>

        <section className="mt-6 md:col-span-2 lg:col-span-5 min-[1500px]:![grid-column:10/span_3] min-[1500px]:row-span-3 min-[1500px]:row-start-1 min-[1500px]:mt-0 min-[1500px]:flex min-[1500px]:flex-col min-[1500px]:rounded-[28px] min-[1500px]:border min-[1500px]:border-border min-[1500px]:bg-card min-[1500px]:px-5 min-[1500px]:pt-5" aria-label={t("dash.recent")}>
          <Heading title={t("dash.recent")} href="/activity" label={t("nav.activity")} />
          <ol className="overflow-hidden rounded-[24px] border border-border bg-card min-[1500px]:rounded-none min-[1500px]:border-0">
            {data.recent.length === 0 ? <li className="px-5 py-6 text-center text-[15px]">{t("dash.noActivity")}</li> : null}
            {data.recent.slice(0, 9).map((r, i) => (
              <li key={r.id} className={cn("min-h-[64px] items-center justify-between gap-4 border-b border-border px-5 py-3 last:border-0 min-[1500px]:flex min-[1500px]:px-0", i < 5 ? "flex" : "hidden")}>
                <span className="min-w-0">
                  <span className="block truncate text-[15px]">{actionLabel(r.action)}</span>
                  <span className="block truncate text-[13px] text-muted-foreground">{r.actor}</span>
                </span>
                <span className="shrink-0 text-[13px] text-muted-foreground">{relative(r.at)}</span>
              </li>
            ))}
          </ol>
        </section>
      </div>

      <LayerSheet open={layer?.kind === "calendar"} origin={layer?.origin ?? null} onBack={close} title={t("dash.month")}>
        <div className="mx-auto h-full max-w-[1040px] px-4 pb-6 sm:px-6">
          <div className="h-full max-h-[860px] overflow-hidden rounded-[28px] border border-border bg-card"><MonthCalendar timeZone={me.branch.timeZone} lang={lang} /></div>
        </div>
      </LayerSheet>
      <LayerSheet open={layer?.kind === "start"} origin={layer?.origin ?? null} onBack={close} title={t("dash.start")}>
        <StartList actions={actions} />
      </LayerSheet>
    </div>
  );
}
