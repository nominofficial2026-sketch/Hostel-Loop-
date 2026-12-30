"use client";

import { useCallback, useState } from "react";
import { ArrowRight, Check, CheckCheck, PackageCheck, Send, Truck, Undo2, UserRoundCheck, X } from "lucide-react";
import { useSession } from "@/components/providers/SessionProvider";
import { Alert, Button, Input, Keypad, PageHeader } from "@/components/ui/primitives";
import { LayerSheet, originOf, type Origin } from "@/components/ui/LayerSheet";
import { Loading } from "@/components/ui/Loading";
import { ReasonDialog } from "@/components/ui/ReasonDialog";
import { toastManager } from "@/components/ui/toast";
import { AllClear, JobTile, ParcelTile, tileGrid } from "./parts";
import FoldSend from "@/components/reactbits/FoldSend";
import { runOp } from "@/lib/client/api";
import { useData } from "@/lib/client/useData";
import { formatDateTime, relative } from "@/lib/client/format";
import { cn } from "@/lib/utils";
import { type ParcelRow } from "./types";
import { LoadError, StaleBanner } from "@/components/features/common";

type Batch = { batch_id: string; batch_no: number; carrier: string; carrier_mine: boolean; not_taken: boolean; parcel_ids: string[]; outgoing_count: number; created_at: string; created_by: string; created_by_id: string; status: string; attempts: number; receiving_count: string };
interface Person { staff_id: string; name: string; role: string }
interface Data {
  nextBatch: number;
  carriers: Person[];
  batches: Batch[];
  recentBatches: Array<{ batch_id: string; batch_no: number; count: number; status: string; created_at: string; received_at: string; received_by: string }>;
  handovers: Array<{ handover_id: string; parcel_ids: string[]; from: string; to: string; to_staff_id: string; status: string; created_at: string; note: string; mine: boolean }>;
  receivers: Person[];
  atGate: ParcelRow[];
  inRoom: ParcelRow[];
  withStaff: ParcelRow[];
}
type Job = "send" | "carry" | "receive" | "give" | "back";

const toast = (title: string, type: "success" | "error" | "warning" = "success") => toastManager.add({ title, type });
const column = "mx-auto w-full max-w-[1040px] px-4 pb-8 sm:px-6 xl:max-w-[1480px]";

/** Pictures of the jobs, one tap each. Every job then opens as its own layer, one step at a time. */
export function Transfers() {
  const { t, can, online } = useSession();
  const d = useData<Data>("/api/data/transfers", { pollMs: 20_000 });
  const [job, setJob] = useState<{ kind: Job; origin: Origin } | null>(null);
  const [declining, setDeclining] = useState("");
  const close = useCallback(() => setJob(null), []);
  const open = (kind: Job) => (e: { currentTarget: Element }) => setJob({ kind, origin: originOf(e) });
  const data = d.data;
  const layer = (kind: Job) => ({ open: job?.kind === kind, origin: job?.origin ?? null, onClose: close, reload: d.reload });
  const mine = data?.handovers.filter((h) => h.mine && h.status === "pending") ?? [];

  // Batches the guard made for me: I count them at the gate before they are mine.
  const toTake = data?.batches.filter((b) => b.carrier_mine && b.not_taken) ?? [];
  const arriving = data?.batches.filter((b) => can("parcel.batch.create") || !b.not_taken) ?? [];
  const [taking, setTaking] = useState("");

  return (
    <div className="fill">
      <PageHeader title={t("nav.transfers")} />
      <StaleBanner stale={d.stale} at={d.at} />
      {d.error && !data ? <LoadError error={d.error} onRetry={d.reload} /> : null}
      {!data && !d.error ? <Loading /> : null}
      {data ? (
        <div className="fill space-y-4">
          {/* Someone is standing next to you with parcels: that comes first. */}
          {toTake.map((b) => (
            <section key={b.batch_id} className="stage-in flex flex-col gap-4 rounded-[28px] border-2 border-brand bg-card p-5 md:flex-row md:items-center md:p-6">
              <span className="font-display text-[30px] uppercase leading-none text-brand md:text-[44px]">{t("job.batch")} {b.batch_no}</span>
              <p className="min-w-0 flex-1 text-[16px] leading-snug md:text-[19px]"><b className="font-medium">{b.created_by}</b> {t("job.gaveYou")}</p>
              <Button size="xl" disabled={!online} onClick={(e) => { setTaking(b.batch_id); open("carry")(e); }}>{t("job.countNow")} <ArrowRight className="h-5 w-5" aria-hidden="true" /></Button>
            </section>
          ))}
          {mine.map((h) => (
            <section key={h.handover_id} className="stage-in flex flex-col gap-4 rounded-[28px] border-2 border-brand bg-card p-5 md:flex-row md:items-center md:p-6">
              <span className="font-display text-[40px] leading-none text-brand md:text-[64px]">{h.parcel_ids.length}</span>
              <p className="min-w-0 flex-1 text-[16px] md:text-[19px] leading-snug"><b className="font-medium">{h.from}</b> {t("job.gaveYou")}{h.note ? <span className="block text-[15px] text-muted-foreground">{h.note}</span> : null}</p>
              <span className="grid grid-cols-2 gap-2.5">
                <Button size="xl" disabled={!online} onClick={async () => { try { await runOp("parcel.handover.accept", { handover_id: h.handover_id }); toast(t("job.accept")); d.reload(); } catch (e) { toast((e as Error).message, "error"); } }}><Check className="h-5 w-5" aria-hidden="true" /> {t("job.accept")}</Button>
                <Button size="xl" variant="outline" disabled={!online} onClick={() => setDeclining(h.handover_id)}><X className="h-5 w-5" aria-hidden="true" /> {t("job.decline")}</Button>
              </span>
            </section>
          ))}

          <div className="grid gap-3 md:grid-cols-2 md:gap-4 md:[&>*:first-child:nth-last-child(odd)]:col-span-2 lg:grid-cols-3 xl:max-h-[480px] xl:flex-1 lg:[&>*:first-child:nth-last-child(odd)]:col-span-1">
            {can("parcel.batch.create") ? <JobTile i={0} title={`${t("job.giveWarden")} · ${t("job.batch")} ${data.nextBatch}`} count={data.atGate.length} icon={Send} onClick={open("send")} /> : null}
            {can("parcel.batch.accept") || can("parcel.batch.create") ? <JobTile i={1} title={can("parcel.batch.accept") ? t("job.arriving") : t("m.onWay")} count={arriving.length} icon={Truck} onClick={open("receive")} /> : null}
            {can("parcel.handover") ? <JobTile i={2} title={t("transfer.handoverStaff")} count={data.inRoom.length} icon={UserRoundCheck} onClick={open("give")} /> : null}
          </div>

          {can("parcel.handover") && data.withStaff.length ? (
            <button type="button" onClick={open("back")} className="stage-in flex h-[76px] w-full items-center gap-4 rounded-full bg-brand-soft pl-3 pr-6 text-left text-[15px] md:text-[18px] font-medium transition-transform active:scale-[0.99]" style={{ animationDelay: "210ms" }}>
              <span className="num grid h-[52px] w-[52px] shrink-0 place-items-center rounded-full bg-brand text-[17px] md:text-[20px] text-brand-foreground">{data.withStaff.length}</span>
              <span className="flex-1 truncate">{t("stage.with_staff")}</span>
              <ArrowRight className="h-5 w-5 text-brand" aria-hidden="true" />
            </button>
          ) : null}

          {data.recentBatches.length ? (
            <section className="stage-in rounded-[28px] border border-border bg-card p-5 md:p-6" style={{ animationDelay: "280ms" }}>
              <h2 className="font-display text-[18px] md:text-[24px] uppercase leading-none">{t("job.recent")}</h2>
              <ul className="mt-3 divide-y divide-border">
                {data.recentBatches.slice(0, 5).map((b) => {
                  const ok = b.status === "accepted";
                  return (
                    <li key={b.batch_id} className="flex min-h-[68px] items-center gap-4">
                      <span className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-full", ok ? "bg-success-soft text-success" : "bg-secondary text-muted-foreground")}>{ok ? <CheckCheck className="h-5 w-5" aria-hidden="true" /> : <X className="h-5 w-5" aria-hidden="true" />}</span>
                      <span className="w-10 font-display text-[21px] md:text-[30px] leading-none">{b.count}</span>
                      <span className="min-w-0 flex-1 truncate text-[16px]">{b.batch_no ? `${t("job.batch")} ${b.batch_no} · ` : ""}{ok ? `${t("m.by")} ${b.received_by}` : t("common.cancelled")}</span>
                      <span className="shrink-0 text-[14px] text-muted-foreground">{relative(b.created_at)}</span>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}

          <SendLayer {...layer("send")} rows={data.atGate} carriers={data.carriers} batchNo={data.nextBatch} />
          <CarryLayer {...layer("carry")} batch={data.batches.find((b) => b.batch_id === taking)} />
          <ReceiveLayer {...layer("receive")} batches={arriving} />
          <GiveLayer {...layer("give")} rows={data.inRoom} receivers={data.receivers} />
          <LayerSheet open={job?.kind === "back"} origin={job?.origin ?? null} onBack={close} title={t("stage.with_staff")}>
            <ul className={cn(column, tileGrid)}>
              {data.withStaff.map((p, i) => (
                <ParcelTile key={p.parcel_id} i={i} p={p} href={`/parcels/${encodeURIComponent(p.parcel_id)}`} note={p.holder} action={
                  <Button size="lg" className="w-full" disabled={!online} onClick={async () => { try { await runOp("parcel.handover.return", { parcel_ids: [p.parcel_id] }); toast(t("job.backToRoom")); d.reload(); } catch (e) { toast((e as Error).message, "error"); } }}><Undo2 className="h-5 w-5" aria-hidden="true" /> {t("job.backToRoom")}</Button>
                } />
              ))}
            </ul>
          </LayerSheet>
          <ReasonDialog open={!!declining} title={t("job.decline")} onClose={() => setDeclining("")} onSubmit={async (reason) => { await runOp("parcel.handover.decline", { handover_id: declining, reason }); d.reload(); }} />
        </div>
      ) : null}
    </div>
  );
}

interface LayerProps { open: boolean; origin: Origin | null; onClose: () => void; reload: () => void }

function useSelection() {
  const [picked, setPicked] = useState<string[]>([]);
  const toggle = (id: string) => setPicked((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  return { picked, setPicked, toggle };
}

/** Step 1 of sending and giving: tap the photos. */
function PickGrid({ rows, picked, toggle }: { rows: ParcelRow[]; picked: string[]; toggle: (id: string) => void }) {
  return <ul className={cn(column, tileGrid)}>{rows.map((p, i) => <ParcelTile key={p.parcel_id} i={i} p={p} on={picked.includes(p.parcel_id)} onPick={() => toggle(p.parcel_id)} />)}</ul>;
}

function PickFooter({ all, picked, setPicked, onNext }: { all: string[]; picked: string[]; setPicked: (ids: string[]) => void; onNext: () => void }) {
  const { t } = useSession();
  const full = picked.length === all.length;
  return (
    <div className="mx-auto grid max-w-[640px] grid-cols-[auto_1fr] gap-2.5">
      <Button size="xl" variant="soft" onClick={() => setPicked(full ? [] : all)}>{full ? t("job.clear") : t("job.selectAll")}</Button>
      <Button size="xl" disabled={!picked.length} onClick={onNext}>{picked.length ? <span className="font-display text-[19px] md:text-[26px] leading-none">{picked.length}</span> : null} {t("common.next")} <ArrowRight className="h-5 w-5" aria-hidden="true" /></Button>
    </div>
  );
}

/** One big number and the keypad. The count is always typed by hand: that is the safety check. */
function CountPad({ value, onChange, label, error }: { value: string; onChange: (v: string) => void; label: string; error?: string }) {
  return (
    <div className="mx-auto flex h-full w-full max-w-[520px] flex-col gap-3 px-4 md:justify-center">
      <div className={cn("flex min-h-[150px] flex-1 flex-col items-center md:max-h-[340px] justify-center rounded-[28px] px-5 text-center", error ? "bg-danger-soft" : "pixel-blue text-white")}>
        <p className="text-[15px] md:text-[18px]">{label}</p>
        <output className="font-display text-[64px] md:text-[clamp(5rem,16dvh,9rem)] leading-[1.05]">{value || <span className="opacity-40">0</span>}</output>
        {error ? <p role="alert" className="pb-3 text-[16px] text-destructive">{error}</p> : null}
      </div>
      <Keypad onKey={(k) => onChange(k === "back" ? value.slice(0, -1) : (value + k).slice(0, 3))} />
    </div>
  );
}

const sendWidth = () => Math.min(window.innerWidth - 32, 488);

/** Who gets the parcels: one big button per person. */
function PeopleGrid({ people, value, onPick }: { people: Person[]; value: string; onPick: (id: string) => void }) {
  return (
    <ul className={cn(column, "grid gap-2.5 md:grid-cols-2")}>
      {people.map((r, i) => {
        const on = value === r.staff_id;
        return (
          <li key={r.staff_id} className="stage-in" style={{ animationDelay: `${Math.min(i, 9) * 40}ms` }}>
            <button type="button" aria-pressed={on} onClick={() => onPick(r.staff_id)} className={cn("flex h-[88px] w-full items-center gap-4 rounded-full border-2 bg-card pl-3 pr-6 text-left transition-[transform,border-color] duration-200 active:scale-[0.98]", on ? "border-brand" : "border-transparent")}>
              <span className={cn("grid h-16 w-16 shrink-0 place-items-center rounded-full font-display text-[18px] md:text-[24px] uppercase transition-colors duration-200", on ? "bg-brand text-brand-foreground" : "bg-secondary")}>{on ? <Check className="h-7 w-7" aria-hidden="true" /> : r.name.slice(0, 1)}</span>
              <span className="min-w-0"><span className="block truncate text-[16px] md:text-[19px] font-medium">{r.name}</span><span className="block truncate text-[14px] text-muted-foreground">{r.role}</span></span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Guard → warden in three steps: tap the parcels, choose the warden, count. The choice is frozen
 * after step one, so a parcel that arrives meanwhile waits for the next batch.
 */
function SendLayer({ open, origin, onClose, reload, rows, carriers, batchNo }: LayerProps & { rows: ParcelRow[]; carriers: Person[]; batchNo: number }) {
  const { t, online } = useSession();
  const [chosen, setChosen] = useState<string[] | null>(null); // null = everything at the gate
  const [step, setStep] = useState<"pick" | "who" | "count">("pick");
  const [to, setTo] = useState("");
  const [count, setCount] = useState("");
  const [error, setError] = useState("");
  const all = rows.map((p) => p.parcel_id);
  const picked = chosen ?? all;
  const toggle = (id: string) => setChosen(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]);
  const warden = to || (carriers.length === 1 ? carriers[0].staff_id : "");
  const reset = () => {
    setChosen(null);
    setStep("pick");
    setTo("");
    setCount("");
    setError("");
  };
  const back = () => {
    setCount("");
    setError("");
    if (step === "count") return setStep("who");
    if (step === "who") return setStep("pick");
    reset();
    onClose();
  };
  return (
    <LayerSheet
      open={open}
      origin={origin}
      onBack={back}
      title={step === "pick" ? `${t("job.batch")} ${batchNo}` : step === "who" ? t("job.whichWarden") : t("job.giveWarden")}
      footer={
        !rows.length ? null : step === "pick" ? (
          <PickFooter all={all} picked={picked} setPicked={setChosen} onNext={() => { setChosen(picked); setStep("who"); }} />
        ) : step === "who" ? (
          <div className="mx-auto max-w-[488px]"><Button size="xl" className="w-full" disabled={!warden} onClick={() => setStep("count")}>{t("common.next")} <ArrowRight className="h-5 w-5" aria-hidden="true" /></Button></div>
        ) : (
          <div className="flex flex-col items-center gap-2">
            {!online ? <Alert tone="warn">{t("common.offlineBlocked")}</Alert> : null}
            {/* React Bits FoldSend: the paper plane folds while sending and takes off on success. */}
            <FoldSend
              label={t("job.giveWarden")} pendingLabel="…" successLabel="✓" retryLabel={t("common.retry")}
              disabled={!count || !online} width={sendWidth()} height={76} radius={999}
              color="var(--primary-foreground)" background="var(--primary)" successColor="var(--success)" errorColor="var(--destructive)"
              onSend={async () => {
                setError("");
                try {
                  await runOp("parcel.batch.create", { parcel_ids: picked, outgoing_count: Number(count), carrier_staff_id: warden });
                } catch (e) {
                  setError((e as Error).message);
                  throw e;
                }
              }}
              onSuccess={() => {
                reset();
                onClose();
                toast(t("job.nextBatch"));
                reload();
              }}
            />
          </div>
        )
      }
    >
      {!rows.length ? <div className={column}><AllClear>{t("job.nothingGate")}</AllClear></div>
        : step === "count" ? <CountPad value={count} onChange={(v) => { setError(""); setCount(v); }} label={t("job.howMany")} error={error} />
        : step === "who" ? (carriers.length ? <PeopleGrid people={carriers} value={warden} onPick={setTo} /> : <div className={column}><Alert tone="warn">{t("job.noWarden")}</Alert></div>)
        : <PickGrid rows={rows} picked={picked} toggle={toggle} />}
    </LayerSheet>
  );
}

/** Warden at the gate: count what the guard hands over. Only a matching number moves the parcels. */
function CarryLayer({ open, origin, onClose, reload, batch }: LayerProps & { batch?: Batch }) {
  const { t, online } = useSession();
  const [count, setCount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const close = () => {
    setCount("");
    setError("");
    onClose();
  };
  async function take() {
    if (!batch) return;
    setBusy(true);
    setError("");
    try {
      const r = await runOp<{ status: string }>("parcel.batch.carry", { batch_id: batch.batch_id, count: Number(count) });
      if (r.result.status === "carried") {
        toast(t("job.taken"));
        close();
      } else {
        setError(t("job.gateMismatch"));
        setCount("");
      }
      reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <LayerSheet open={open} origin={origin} onBack={close} title={`${t("job.takeGate")}${batch ? ` · ${t("job.batch")} ${batch.batch_no}` : ""}`} footer={<div className="mx-auto max-w-[488px]"><Button size="xl" className="w-full" disabled={!count || !online || !batch} loading={busy} onClick={() => void take()}><Check className="h-5 w-5" aria-hidden="true" /> {t("job.accept")}</Button></div>}>
      <CountPad value={count} onChange={(v) => { setError(""); setCount(v); }} label={t("job.countAtGate")} error={error} />
    </LayerSheet>
  );
}

function ReceiveLayer({ open, origin, onClose, reload, batches }: LayerProps & { batches: Batch[] }) {
  const { t, can, me, online } = useSession();
  const [id, setId] = useState("");
  const [count, setCount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [cancelling, setCancelling] = useState("");
  const accept = can("parcel.batch.accept");
  const b = batches.find((x) => x.batch_id === id);
  const back = () => {
    if (!b) return onClose();
    setId("");
    setCount("");
    setError("");
  };
  async function confirm() {
    if (!b) return;
    setBusy(true);
    setError("");
    try {
      const r = await runOp<{ status: string; accepted?: number; ready_now?: number }>("parcel.batch.accept", { batch_id: b.batch_id, receiving_count: Number(count) });
      setCount("");
      reload();
      if (r.result.status === "accepted") {
        const { accepted = 0, ready_now: ready = 0 } = r.result;
        toast([`${t("transfer.received")}: ${accepted}`, ready ? `${t("stage.ready")}: ${ready}` : t("transfer.readyLater")].join(" · "));
        setId("");
        onClose();
      } else setError(t("transfer.mismatch"));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <LayerSheet open={open} origin={origin} onBack={back} title={accept ? t("job.arriving") : t("m.onWay")} footer={b ? <div className="mx-auto max-w-[488px]"><Button size="xl" className="w-full" disabled={!count || !online} loading={busy} onClick={() => void confirm()}><PackageCheck className="h-6 w-6" aria-hidden="true" /> {t("transfer.accept")}</Button></div> : null}>
      {b ? (
        <CountPad value={count} onChange={(v) => { setError(""); setCount(v); }} label={t("transfer.countReceived")} error={error} />
      ) : (
        <div className={cn(column, "space-y-3")}>
          {!batches.length ? <AllClear icon={Truck}>{t("job.nothingWay")}</AllClear> : null}
          {batches.map((x, i) => {
            const wrong = x.status === "discrepancy";
            return (
              <section key={x.batch_id} style={{ animationDelay: `${i * 60}ms` }} className={cn("stage-in rounded-[28px] border-2 bg-card p-5", wrong ? "border-destructive" : "border-transparent")}>
                <div className="flex items-center gap-4">
                  <span className={cn("grid h-16 w-16 shrink-0 place-items-center rounded-full", wrong ? "bg-danger-soft text-destructive" : "bg-brand-soft text-brand")}><Truck className="h-8 w-8" strokeWidth={1.6} aria-hidden="true" /></span>
                  <p className="min-w-0 flex-1"><span className="block truncate text-[16px] md:text-[19px] font-medium">{x.batch_no ? `${t("job.batch")} ${x.batch_no} · ` : ""}{x.not_taken ? `${t("job.waitingFor")} ${x.carrier}` : x.carrier || x.created_by}</span><span className="text-[15px] text-muted-foreground">{formatDateTime(x.created_at)}</span></p>
                </div>
                {/* IDs only once the count was wrong: before that they would give the number away. */}
                {wrong ? <Alert tone="danger" className="mt-4">{t("transfer.mismatch")} <span className="mt-1 block text-[13px]">{x.parcel_ids.join(", ")}</span></Alert> : null}
                <div className="mt-4 flex flex-wrap gap-2.5">
                  {accept && !x.not_taken ? <Button size="xl" className="flex-1" onClick={() => setId(x.batch_id)}>{wrong ? t("job.countAgain") : t("job.countNow")} <ArrowRight className="h-5 w-5" aria-hidden="true" /></Button> : null}
                  {x.status === "pending" && ((x.created_by_id === me.staffId && can("parcel.batch.create")) || can("exceptions.review")) ? <Button size="xl" variant="soft" onClick={() => setCancelling(x.batch_id)}>{t("job.cancelSend")}</Button> : null}
                </div>
              </section>
            );
          })}
        </div>
      )}
      <ReasonDialog open={!!cancelling} title={t("job.cancelSend")} onClose={() => setCancelling("")} onSubmit={async (reason) => { await runOp("parcel.batch.cancel", { batch_id: cancelling, reason }); reload(); }} />
    </LayerSheet>
  );
}

function GiveLayer({ open, origin, onClose, reload, rows, receivers }: LayerProps & { rows: ParcelRow[]; receivers: Data["receivers"] }) {
  const { t, online } = useSession();
  const { picked, setPicked, toggle } = useSelection();
  const [choosing, setChoosing] = useState(false);
  const [to, setTo] = useState("");
  const [note, setNote] = useState("");
  const back = () => (choosing ? setChoosing(false) : onClose());
  return (
    <LayerSheet
      open={open}
      origin={origin}
      onBack={back}
      title={choosing ? t("job.who") : t("job.pickGive")}
      footer={
        !rows.length ? null : !choosing ? (
          <PickFooter all={rows.map((p) => p.parcel_id)} picked={picked} setPicked={setPicked} onNext={() => setChoosing(true)} />
        ) : (
          <div className="mx-auto flex max-w-[488px] flex-col items-center gap-2.5">
            <Input aria-label={t("job.note")} placeholder={t("job.note")} value={note} onChange={(e) => setNote(e.target.value)} className="h-14 w-full" />
            <FoldSend
              label={`${t("transfer.handoverStaff")} · ${picked.length}`} pendingLabel="…" successLabel="✓" retryLabel={t("common.retry")}
              disabled={!to || !online} width={sendWidth()} height={76} radius={999}
              color="var(--primary-foreground)" background="var(--primary)" successColor="var(--success)" errorColor="var(--destructive)"
              onSend={async () => {
                try {
                  await runOp("parcel.handover.create", { parcel_ids: picked, to_staff_id: to, note });
                } catch (e) {
                  toast((e as Error).message, "error");
                  throw e;
                }
              }}
              onSuccess={() => {
                setPicked([]);
                setNote("");
                setTo("");
                setChoosing(false);
                onClose();
                reload();
              }}
            />
          </div>
        )
      }
    >
      {!rows.length ? (
        <div className={column}><AllClear>{t("job.nothingRoom")}</AllClear></div>
      ) : !choosing ? (
        <PickGrid rows={rows} picked={picked} toggle={toggle} />
      ) : (
        <PeopleGrid people={receivers} value={to} onPick={setTo} />
      )}
    </LayerSheet>
  );
}
