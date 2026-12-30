"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { useSession } from "@/components/providers/SessionProvider";
import { KeyValue, Segmented } from "@/components/ui/primitives";
import { LoadError, ParcelPhoto, StageBadge } from "@/components/features/common";
import { EVENT_LABEL, type ParcelDetailData } from "@/components/features/parcels/ParcelDetail";
import { useData } from "@/lib/client/useData";
import { formatDateTime } from "@/lib/client/format";
import { cn } from "@/lib/utils";
import { squareButton } from "@/components/features/home/HomeParts";
import { Loading } from "@/components/ui/Loading";
import { TopBar } from "../components/parts";

/** Photo first, on its own; a beat later the details rise in under it and the action slides up. */
export function MobileParcelDetail({ id }: { id: string }) {
  const { t, can } = useSession();
  const { data, error, reload } = useData<ParcelDetailData>(`/api/data/parcel?id=${encodeURIComponent(id)}`);
  const [tab, setTab] = useState<"about" | "journey">("about");
  const [settled, setSettled] = useState(false);
  const loaded = !!data;
  useEffect(() => {
    if (!loaded) return;
    const timer = setTimeout(() => setSettled(true), window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 700);
    return () => clearTimeout(timer);
  }, [loaded]);

  const back = <Link href="/m/parcels" aria-label={t("common.back")} className={squareButton}><ArrowLeft className="h-[21px] w-[21px]" aria-hidden="true" /></Link>;
  if (!data) return (<><TopBar title={t("m.parcel")} left={back} />{error ? <LoadError error={error} onRetry={reload} /> : <Loading />}</>);

  const p = data.parcel;
  const action =
    p.stage === "ready" && can("parcel.collect") ? { href: "/m/collect", label: t("m.handToStudent") }
    : p.stage === "at_gate" && can("parcel.batch.create") ? { href: "/transfers", label: t("transfer.sendBatch") }
    : null;

  return (
    <>
      <div className="stage-in relative -mx-4 h-[38dvh] shrink-0">
        <ParcelPhoto parcelId={p.parcel_id} className="h-full w-full !rounded-none" />
        <span className="absolute left-4 top-[max(16px,env(safe-area-inset-top))]">{back}</span>
      </div>

      {settled ? (
        <div className="stage-in relative -mx-4 -mt-7 flex min-h-0 flex-1 flex-col rounded-t-[28px] bg-card px-4 pt-5">
          <div className="flex shrink-0 items-start justify-between gap-3">
            <div className="min-w-0">
              <h1 className="truncate font-display text-[24px] leading-none">{p.unidentified ? t("parcel.noIdTitle") : p.recipient_member_id}</h1>
              <p className="mt-1.5 truncate text-[13px] text-muted-foreground">{data.student ? `${data.student.display_name} · ${data.student.room}` : p.parcel_id}</p>
            </div>
          </div>
          <div className="mt-2.5 shrink-0"><StageBadge stage={p.stage} /></div>
          <div className="mt-4 shrink-0"><Segmented full label={t("m.parcel")} value={tab} onChange={setTab} options={[{ value: "about", label: t("m.about") }, { value: "journey", label: t("m.journey") }]} /></div>
          <div className="mt-4 min-h-0 flex-1 overflow-y-auto pb-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {tab === "about" ? (
            <div key="about" className="hl-fade-up space-y-3">
              {p.label_text ? (
                <div className="rounded-[18px] bg-brand-soft px-4 py-3">
                  <p className="text-[12px] font-medium text-brand">{t("cam.labelText")}</p>
                  <p className="mt-1 text-[14px] leading-[1.5]">{p.label_text}</p>
                </div>
              ) : null}
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3.5 rounded-[18px] bg-background p-4">
                <KeyValue label={t("m.received")}>{formatDateTime(p.received_at)}</KeyValue>
                <KeyValue label={t("m.by")}>{p.received_by}</KeyValue>
                <KeyValue label={t("m.gate")}>{p.gate_location}</KeyValue>
                <KeyValue label={t("m.parcelId")}>{p.parcel_id}</KeyValue>
                {p.available_from ? <KeyValue label={t("m.from")}>{formatDateTime(p.available_from)}</KeyValue> : null}
                {p.holder ? <KeyValue label={t("m.heldBy")}>{p.holder}</KeyValue> : null}
              </dl>
            </div>
          ) : (
            <ol key="journey" className="hl-fade-up ml-2 mt-1 space-y-5 border-l-2 border-border pl-6">
              {data.events.map((e, i) => (
                <li key={e.id} className="relative">
                  <span className={cn("absolute -left-[32px] top-1 h-3.5 w-3.5 rounded-full border-[3px] border-card", i === data.events.length - 1 ? "bg-brand" : "bg-foreground")} aria-hidden="true" />
                  <p className="text-[14px] font-medium">{EVENT_LABEL[e.type] ?? e.type}</p>
                  <p className="mt-0.5 text-[13px] text-muted-foreground">{formatDateTime(e.at)} · {e.by}</p>
                </li>
              ))}
            </ol>
          )}
          </div>
        </div>
      ) : null}

      {settled && action ? (
        <div className="stage-in -mx-4 shrink-0 border-t border-border bg-card px-4 pb-[max(20px,env(safe-area-inset-bottom))] pt-3" style={{ animationDelay: "200ms" }}>
          <Link href={action.href} className="flex h-[60px] items-center justify-center gap-3 rounded-full bg-primary text-[16px] font-medium text-primary-foreground transition-transform active:scale-[0.985]">
            {action.label} <ArrowRight className="h-5 w-5" aria-hidden="true" />
          </Link>
        </div>
      ) : null}
    </>
  );
}
