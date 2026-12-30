"use client";

import { Loading } from "@/components/ui/Loading";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { ArrowLeft, CalendarClock, Check, Clock, DoorOpen, HandHelping, Package, Pencil, UserRound, UserRoundCheck } from "lucide-react";
import { useSession } from "@/components/providers/SessionProvider";
import { Alert, Button, Field, Input, Textarea } from "@/components/ui/primitives";
import { Dialog, DialogFooter, DialogHeader, DialogPanel, DialogPopup, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { ReasonDialog } from "@/components/ui/ReasonDialog";
import { cn } from "@/lib/utils";
import { runOp } from "@/lib/client/api";
import { useData } from "@/lib/client/useData";
import { formatDateTime } from "@/lib/client/format";
import type { ParcelStage } from "@/lib/shared/parcel-status";
import { LoadError, ParcelPhoto, StageBadge } from "@/components/features/common";

export interface ParcelDetailData {
  parcel: { parcel_id: string; recipient_member_id: string; gate_location: string; received_at: string; received_by: string; received_by_id: string; label_text: string; photo_hold: boolean; photo_purged_at: string; unidentified: boolean; stage: ParcelStage; available_from: string; holder: string; collected_at: string; origin: string; status: string };
  student: { display_name: string; room: string } | null;
  events: Array<{ id: string; type: string; from: string; to: string; from_staff: string; to_staff: string; at: string; by: string; reference: string; note: string }>;
  corrections: Array<{ field: string; from: string; to: string; reason: string; at: string; by: string }>;
}

export const EVENT_LABEL: Record<string, string> = {
  registered: "Registered at the gate",
  recipient_corrected: "Recipient Member ID corrected",
  batched: "Given to the warden at the gate",
  carried: "Warden took it from the gate",
  batch_cancelled: "Batch cancelled — back at gate",
  transfer_accepted: "Counted and accepted in parcel room",
  released_for_collection: "Released for collection by supervisor",
  collected: "Handed to student",
  handover_started: "Handed to staff — awaiting acceptance",
  handover_completed: "Handed to staff",
  handover_accepted: "Staff accepted custody",
  handover_declined: "Staff declined — back in parcel room",
  returned_to_room: "Returned to parcel room",
};

export function ParcelDetail({ id }: { id: string }) {
  const { me, can, t } = useSession();
  const [holding, setHolding] = useState(false);
  const { data, error, reload } = useData<ParcelDetailData>(`/api/data/parcel?id=${encodeURIComponent(id)}`);
  const [fixing, setFixing] = useState(false);
  const [openedAt] = useState(() => Date.now());
  // Opening a parcel: the photo appears alone, centred; after a beat it glides left (same size)
  // and the details rise in beside it. On phones the details rise in beneath it instead.
  const wrapRef = useRef<HTMLDivElement>(null);
  const photoRef = useRef<HTMLDivElement>(null);
  const [offset, setOffset] = useState(0);
  const [settled, setSettled] = useState(false);
  const loaded = !!data;
  useEffect(() => {
    if (!loaded) return;
    const wrap = wrapRef.current;
    const photo = photoRef.current;
    if (wrap && photo && window.innerWidth >= 768) setOffset((wrap.clientWidth - photo.clientWidth) / 2);
    const id = setTimeout(() => setSettled(true), window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 750);
    return () => clearTimeout(id);
  }, [loaded]);
  if (error && !data) return <LoadError error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  const p = data.parcel;
  const windowMs = me.settings.correction_window_minutes * 60000;
  const facts = [
    { icon: Clock, label: t("m.received"), value: formatDateTime(p.received_at) },
    { icon: UserRound, label: t("m.by"), value: p.received_by },
    { icon: DoorOpen, label: t("m.gate"), value: p.gate_location },
    ...(p.available_from ? [{ icon: CalendarClock, label: t("m.from"), value: formatDateTime(p.available_from) }] : []),
    ...(p.holder ? [{ icon: UserRoundCheck, label: t("m.heldBy"), value: p.holder }] : []),
    ...(p.collected_at ? [{ icon: HandHelping, label: t("stage.collected"), value: formatDateTime(p.collected_at) }] : []),
    { icon: Package, label: t("m.parcelId"), value: p.parcel_id },
  ];
  const rise = (delay: number) => ({ initial: { opacity: 0, y: 20 }, animate: settled ? { opacity: 1, y: 0 } : { opacity: 0, y: 20 }, transition: { duration: 0.5, delay: settled ? delay : 0, ease: [0.32, 0.72, 0, 1] as const } });
  const canFix = p.status === "at_gate" && openedAt - Date.parse(p.received_at) < windowMs && p.received_by_id === me.staffId;
  return (
    <div>
      <header className="stage-in mb-5 flex items-center gap-4">
        <Link href="/parcels?tab=room" aria-label={t("common.back")} className="grid h-14 w-14 shrink-0 place-items-center rounded-full border border-border bg-card transition-transform active:scale-95"><ArrowLeft className="h-6 w-6" aria-hidden="true" /></Link>
        <div className="min-w-0 flex-1">
          <h1 className="t-title truncate">{p.unidentified ? t("parcel.noIdTitle") : p.recipient_member_id}</h1>
          <p className="mt-1.5 truncate text-[16px] text-muted-foreground">{data.student ? [data.student.display_name, data.student.room].filter(Boolean).join(" · ") : p.parcel_id}</p>
        </div>
        <StageBadge stage={p.stage} />
      </header>
      {/* Photo and facts share one height, so their edges line up at every width. */}
      <div ref={wrapRef} className="md:flex md:items-stretch md:gap-4">
        <motion.div ref={photoRef} className="relative min-h-[340px] overflow-hidden rounded-[28px] border border-border bg-card md:min-h-[440px] md:w-1/2 md:shrink-0" initial={{ x: 0 }} animate={{ x: settled ? 0 : offset }} transition={{ duration: settled ? 0.7 : 0, ease: [0.32, 0.72, 0, 1] }}>
          {p.photo_purged_at ? (
            <div className="absolute inset-0 grid place-items-center px-8 text-center text-[15px] text-muted-foreground">Photo deleted {formatDateTime(p.photo_purged_at)}, 90 days after collection.</div>
          ) : (
            <ParcelPhoto parcelId={p.parcel_id} className="absolute inset-0 h-full w-full !rounded-none" />
          )}
        </motion.div>
        <motion.section className="mt-4 flex min-w-0 flex-1 flex-col rounded-[28px] border border-border bg-card p-6 md:mt-0" {...rise(0.3)}>
          <dl className="divide-y divide-border">
            {facts.map((f) => (
              <div key={f.label} className="flex items-center gap-4 py-3.5 first:pt-0">
                <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-secondary"><f.icon className="h-[22px] w-[22px]" strokeWidth={1.7} aria-hidden="true" /></span>
                <div className="min-w-0"><dt className="text-[14px] text-muted-foreground">{f.label}</dt><dd className="truncate text-[15px] md:text-[18px] font-medium">{f.value}</dd></div>
              </div>
            ))}
          </dl>
          {p.label_text ? <p className="mt-2 rounded-[20px] bg-brand-soft px-5 py-4 text-[16px] leading-[1.45]">{p.label_text}</p> : null}
          <div className="mt-auto grid gap-2.5 pt-4">
            {canFix ? <Button size="lg" variant="soft" onClick={() => setFixing(true)}><Pencil className="h-5 w-5" aria-hidden="true" /> {t("parcel.fixId")}</Button> : null}
            {can("exceptions.review") && !p.photo_purged_at ? <Button size="lg" variant="soft" onClick={() => setHolding(true)}>{p.photo_hold ? t("parcel.unholdPhoto") : t("parcel.holdPhoto")}</Button> : null}
          </div>
        </motion.section>
      </div>
      <motion.section className="mt-4 rounded-[28px] border border-border bg-card p-6" {...rise(0.4)}>
        <h2 className="font-display text-[19px] md:text-[26px] uppercase leading-none">{t("m.journey")}</h2>
        <ol className="mt-5">
          {data.events.map((e, i) => {
            const last = i === data.events.length - 1;
            return (
              <li key={e.id} className="relative flex gap-4 pb-6 last:pb-0">
                {last ? null : <span className="absolute left-[15px] top-8 h-full w-0.5 bg-border" aria-hidden="true" />}
                <span className={cn("relative grid h-8 w-8 shrink-0 place-items-center rounded-full", last ? "bg-brand text-brand-foreground" : "bg-secondary")}><Check className="h-4 w-4" aria-hidden="true" /></span>
                <div className="min-w-0 pt-0.5">
                  <p className="text-[15px] md:text-[17px] font-medium leading-snug">{EVENT_LABEL[e.type] ?? e.type}</p>
                  <p className="mt-0.5 text-[14px] text-muted-foreground">{formatDateTime(e.at)} · {e.by}{e.from_staff && e.to_staff ? ` · ${e.from_staff} → ${e.to_staff}` : ""}</p>
                  {e.note ? <p className="mt-0.5 text-[14px] text-muted-foreground">{e.note}</p> : null}
                </div>
              </li>
            );
          })}
        </ol>
        {data.corrections.map((c, i) => (
          <p key={i} className="mt-3 rounded-[16px] bg-secondary px-4 py-3 text-[14px]">{c.field}: <s>{c.from}</s> → <b>{c.to}</b> · {c.by} · {formatDateTime(c.at)} · {c.reason}</p>
        ))}
      </motion.section>
      <ReasonDialog open={holding} title={p.photo_hold ? t("parcel.unholdPhoto") : t("parcel.holdPhoto")} onClose={() => setHolding(false)} onSubmit={async (reason) => { await runOp("parcel.photo.hold", { parcel_id: p.parcel_id, hold: !p.photo_hold, reason }); reload(); }} />
      {fixing ? <FixRecipient parcelId={p.parcel_id} onClose={() => setFixing(false)} onDone={reload} /> : null}
    </div>
  );
}

function FixRecipient({ parcelId, onClose, onDone }: { parcelId: string; onClose: () => void; onDone: () => void }) {
  const [member, setMember] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>Correct recipient</DialogTitle>
          <DialogDescription>Allowed for your own entry within the correction window, while the parcel is still at the gate. The original value is kept.</DialogDescription>
        </DialogHeader>
        <DialogPanel className="space-y-4">
          <Field label="Correct Member ID" htmlFor="fx-m"><Input id="fx-m" value={member} onChange={(e) => setMember(e.target.value.toUpperCase())} /></Field>
          <Field label="Reason" htmlFor="fx-r"><Textarea id="fx-r" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          {error ? <Alert tone="danger">{error}</Alert> : null}
        </DialogPanel>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button loading={busy} disabled={!member || reason.trim().length < 3} onClick={async () => {
            setBusy(true);
            try { await runOp("parcel.correct", { parcel_id: parcelId, member_id: member, reason }); onDone(); onClose(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
          }}>Save</Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
