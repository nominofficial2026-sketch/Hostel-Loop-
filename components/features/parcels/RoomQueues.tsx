"use client";

import { AddPhotoDialog, AssignDialog } from "./ParcelDialogs";
import { ParcelRow } from "./types";
import { useSession } from "@/components/providers/SessionProvider";
import { Loading } from "@/components/ui/Loading";
import { Button } from "@/components/ui/primitives";
import { ReasonDialog } from "@/components/ui/ReasonDialog";
import { AllClear, GroupTiles, ParcelTile, rowsOf, tileGrid, type Group, type Queue, type Queues } from "./parts";
import { runOp } from "@/lib/client/api";
import { relative } from "@/lib/client/format";
import { useData } from "@/lib/client/useData";
import { cn } from "@/lib/utils";
import { useState } from "react";
import { LoadError, StaleBanner } from "@/components/features/common";

const ROOM_GROUPS: Group[] = ["ready", "gate", "way", "room", "help", "done"];

/** Where every parcel is: six picture tiles with numbers, then the photos of the chosen one. */
export function RoomQueues() {
  const { t, can } = useSession();
  const q = useData<Queues>("/api/data/parcels", { pollMs: 30_000 });
  const [chosen, setChosen] = useState<Group | null>(null);
  const [addingPhoto, setAddingPhoto] = useState<ParcelRow | null>(null);
  const [assigning, setAssigning] = useState<ParcelRow | null>(null);
  const [releasing, setReleasing] = useState(false);
  // Open on the first place that has parcels, so the screen is never empty while work waits.
  const group = chosen ?? ROOM_GROUPS.find((g) => rowsOf(q.data, g).length) ?? "ready";
  const rows = rowsOf(q.data, group);
  const held = q.data?.needs_release ?? [];
  const today = new Date().toDateString();
  const supervisor = can("exceptions.review");
  const needs = (key: Queue, p: ParcelRow) => q.data?.[key].some((x) => x.parcel_id === p.parcel_id);
  return (
    <div className="fill space-y-5">
      <StaleBanner stale={q.stale} at={q.at} />
      {q.error && !q.data ? <LoadError error={q.error} onRetry={q.reload} /> : null}
      <GroupTiles show={ROOM_GROUPS} data={q.data} value={group} onChange={setChosen} />
      {group === "help" && held.length && supervisor ? <Button size="xl" onClick={() => setReleasing(true)}>{t("job.release")} · {held.length}</Button> : null}
      {!q.data && !q.error ? <Loading /> : null}
      {q.data && !rows.length ? <AllClear>{t("m.noParcels")}</AllClear> : null}
      <ul key={group} className={tileGrid}>
        {rows.map((p, i) => {
          const earlier = group !== "done" && new Date(p.received_at).toDateString() !== today;
          return (
            <ParcelTile
              key={p.parcel_id}
              i={i}
              p={p}
              href={`/parcels/${encodeURIComponent(p.parcel_id)}`}
              note={<span className={cn(earlier && "text-warning")}>{relative(p.received_at)}{p.holder ? ` · ${p.holder}` : ""}</span>}
              action={group !== "help" ? undefined : needs("unidentified", p) && supervisor ? <Button size="lg" className="w-full" onClick={() => setAssigning(p)}>{t("job.assign")}</Button> : needs("photo_needed", p) ? <Button size="lg" className="w-full" onClick={() => setAddingPhoto(p)}>{t("job.addPhoto")}</Button> : undefined}
            />
          );
        })}
      </ul>
      {addingPhoto ? <AddPhotoDialog parcel={addingPhoto} onClose={() => setAddingPhoto(null)} onDone={q.reload} /> : null}
      {assigning ? <AssignDialog parcel={assigning} onClose={() => setAssigning(null)} onDone={q.reload} /> : null}
      <ReasonDialog open={releasing} title={t("job.release")} onClose={() => setReleasing(false)} onSubmit={async (reason) => { await runOp("parcel.release", { parcel_ids: held.map((p) => p.parcel_id), reason }); q.reload(); }} />
    </div>
  );
}
