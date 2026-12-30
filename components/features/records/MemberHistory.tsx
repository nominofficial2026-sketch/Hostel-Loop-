"use client";

import { useSession } from "@/components/providers/SessionProvider";
import { Badge, Card, PageHeader, SectionTitle } from "@/components/ui/primitives";
import { formatDateTime } from "@/lib/client/format";
import { useData } from "@/lib/client/useData";
import type { ParcelStage } from "@/lib/shared/parcel-status";
import Link from "next/link";
import { LoadError, StageBadge } from "@/components/features/common";

interface MemberData {
  member_id: string;
  student: { display_name: string; room: string; floor: string; status: string } | null;
  laundry: Array<{ intake_id: string; cycle: string; cycle_status: string; room: string; count: number; returned: number | null; recorded_at: string; recorded_by: string; corrections: Array<{ field: string; from: string; to: string; at: string; reason: string }> }>;
  parcels: Array<{ parcel_id: string; received_at: string; stage: ParcelStage }>;
}

export function MemberHistory({ id }: { id: string }) {
  const { t } = useSession();
  const d = useData<MemberData>(`/api/data/member?id=${encodeURIComponent(id)}`);
  if (d.error && !d.data) return <LoadError error={d.error} onRetry={d.reload} />;
  const m = d.data;
  return (
    <div className="hl-fade-up">
      <PageHeader title={m?.student?.display_name ?? id} subtitle={m ? `${t("common.memberId")} ${m.member_id}${m.student?.room ? ` · ${t("common.room")} ${m.student.room}` : ""}${m.student?.floor ? ` · ${m.student.floor}` : ""}` : undefined} actions={m?.student?.status === "inactive" ? <Badge tone="muted">inactive</Badge> : null} />
      {m ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="p-5">
            <SectionTitle title={t("nav.laundry")} />
            {m.laundry.length ? (
              <ul className="space-y-2">
                {m.laundry.map((l) => (
                  <li key={l.intake_id} className="rounded-[16px] bg-muted p-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[14px] font-medium">{l.cycle}</span>
                      <Badge tone={l.returned === null ? "warn" : l.returned === l.count ? "ok" : "danger"}>{l.returned === null ? `${l.count} out` : `${l.returned}/${l.count} back`}</Badge>
                    </div>
                    <p className="text-[12.5px] text-muted-foreground">{t("common.room")} {l.room} · {formatDateTime(l.recorded_at)} · {l.recorded_by}</p>
                    {l.corrections.map((c, i) => <p key={i} className="mt-1 text-[12px] text-muted-foreground">Corrected {c.field}: <s>{c.from}</s> → {c.to} ({c.reason})</p>)}
                  </li>
                ))}
              </ul>
            ) : <p className="text-[13.5px] text-muted-foreground">No laundry records.</p>}
          </Card>
          <Card className="p-5">
            <SectionTitle title={t("nav.parcels")} />
            {m.parcels.length ? (
              <ul className="space-y-2">
                {m.parcels.map((p) => (
                  <li key={p.parcel_id}>
                    <Link href={`/parcels/${encodeURIComponent(p.parcel_id)}`} className="flex items-center justify-between gap-2 rounded-[16px] bg-muted p-3 hover:bg-secondary">
                      <span><span className="block text-[14px] font-medium">{p.parcel_id}</span><span className="text-[12.5px] text-muted-foreground">{formatDateTime(p.received_at)}</span></span>
                      <StageBadge stage={p.stage} />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : <p className="text-[13.5px] text-muted-foreground">No parcels.</p>}
          </Card>
        </div>
      ) : null}
    </div>
  );
}
