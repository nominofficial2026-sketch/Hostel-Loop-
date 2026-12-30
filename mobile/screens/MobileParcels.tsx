"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight, HandHelping, Search, X } from "lucide-react";
import { useSession } from "@/components/providers/SessionProvider";
import { LoadError, ParcelPhoto, StageBadge, StaleBanner } from "@/components/features/common";
import { GROUPS, GroupTiles, rowsOf, type Group, type Queues } from "@/components/features/parcels/parts";
import { useData } from "@/lib/client/useData";
import { relative } from "@/lib/client/format";
import { Rise, squareButton } from "@/components/features/home/HomeParts";
import { Loading } from "@/components/ui/Loading";
import { TopBar } from "../components/parts";

const SHOW: Group[] = ["all", "gate", "way", "room", "ready", "help"];

export function MobileParcels() {
  const { t, can } = useSession();
  const q = useData<Queues>("/api/data/parcels", { pollMs: 30_000 });
  const [group, setGroup] = useState<Group>("all");
  const [find, setFind] = useState<string | null>(null);

  const needle = (find ?? "").trim().toUpperCase();
  const rows = rowsOf(q.data, group)
    .filter((p) => !needle || p.parcel_id.toUpperCase().includes(needle) || p.recipient_member_id.toUpperCase().includes(needle) || (p.label_text ?? "").toUpperCase().includes(needle));

  return (
    <>
      <TopBar
        title={t("nav.parcels")}
        left={can("parcel.collect") ? <Link href="/m/collect" aria-label={t("parcel.collect")} className={squareButton}><HandHelping className="h-[21px] w-[21px]" strokeWidth={1.8} aria-hidden="true" /></Link> : undefined}
        right={
          <button type="button" aria-label={t("m.find")} aria-expanded={find !== null} onClick={() => setFind(find === null ? "" : null)} className={squareButton}>
            {find === null ? <Search className="h-[21px] w-[21px]" strokeWidth={1.8} aria-hidden="true" /> : <X className="h-[21px] w-[21px]" aria-hidden="true" />}
          </button>
        }
      />
      {find !== null ? <input autoFocus value={find} onChange={(e) => setFind(e.target.value)} placeholder={t("m.find")} aria-label={t("m.find")} className="stage-in mb-3 h-14 w-full shrink-0 rounded-full border border-border-strong bg-card px-6 text-[16px] outline-none focus:border-brand focus:shadow-[0_0_0_4px_var(--brand-soft)] focus-visible:outline-none" /> : null}

      {/* All six groups at once; the count tells staff where the work is before they tap. */}
      <GroupTiles show={SHOW} data={q.data} value={group} onChange={setGroup} />

      {/* The list is its own white panel and the only part that scrolls. */}
      <section className="-mx-4 mt-3 flex min-h-0 flex-1 flex-col rounded-t-[28px] border-t border-border bg-card px-4 pt-5">
      <div className="flex shrink-0 items-baseline justify-between">
        <h2 className="font-display text-[17px] uppercase leading-none">{t(GROUPS.find((x) => x.id === group)!.label)}</h2>
        <p className="num text-[13px] font-medium text-muted-foreground">{rows.length}</p>
      </div>

      <div className="mt-3 min-h-0 flex-1 overflow-y-auto overscroll-contain pb-8 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <StaleBanner stale={q.stale} at={q.at} />
        {q.error && !q.data ? <LoadError error={q.error} onRetry={q.reload} /> : null}
        {q.loading && !q.data ? <Loading className="min-h-[40dvh]" /> : null}
        {q.data && !rows.length ? <p className="rounded-[24px] border border-dashed border-border-strong px-4 py-12 text-center text-[14px]">{needle ? t("m.noMatch") : t("m.noParcels")}</p> : null}
        <ul className="space-y-2">
          {rows.map((p, i) => (
            <li key={p.parcel_id}>
              <Rise i={Math.min(i, 8)}>
                <Link href={`/m/parcels/${encodeURIComponent(p.parcel_id)}`} className="flex items-center gap-4 rounded-[22px] bg-background p-2.5 transition-transform active:scale-[0.985]">
                  <ParcelPhoto parcelId={p.parcel_id} className="h-[84px] w-[84px] shrink-0 !rounded-[16px]" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-display text-[17px] leading-none">{p.unidentified ? `“${p.label_text}”` : p.recipient_member_id}</span>
                    <span className="mt-1.5 block truncate text-[12.5px] text-muted-foreground">{p.parcel_id} · {relative(p.received_at)}</span>
                    <span className="mt-2.5 block"><StageBadge stage={p.stage} /></span>
                  </span>
                  <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                </Link>
              </Rise>
            </li>
          ))}
        </ul>
      </div>
      </section>
    </>
  );
}
