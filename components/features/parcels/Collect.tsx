"use client";

import { ParcelGlyph } from "@/components/brand/RoleGlyphs";
import { ParcelRow } from "./types";
import { squareButton } from "@/components/features/home/HomeParts";
import { useSession } from "@/components/providers/SessionProvider";
import SlideCommit from "@/components/reactbits/SlideCommit";
import { ContinueButton } from "@/components/ui/ContinueButton";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "@/components/ui/dialog";
import { Alert, Button, Card, MemberKeypad, SectionTitle } from "@/components/ui/primitives";
import { BigEntry, ParcelTile } from "./parts";
import { apiGet, runOp } from "@/lib/client/api";
import { usePhone } from "@/lib/client/usePhone";
import { normaliseMemberId } from "@/lib/shared/validation";
import { cn } from "@/lib/utils";
import { TopBar } from "@/mobile/components/parts";
import { ArrowLeft, HandHelping } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

export function Collect() {
  const { t, online } = useSession();
  const [member, setMember] = useState("");
  const [data, setData] = useState<null | { member_id: string; student: { display_name: string; room: string } | null; parcels: ParcelRow[] }>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<string[] | null>(null);
  const phone = usePhone();

  async function find() {
    const id = normaliseMemberId(member);
    if (!id) return setError("That Member ID is not valid.");
    setError("");
    setDone(null);
    try {
      const r = await apiGet<NonNullable<typeof data>>(`/api/data/parcels-member?member=${encodeURIComponent(id)}`);
      setData(r);
      setSelected(new Set()); // the worker ticks each box after reading its code
    } catch (e) {
      setError((e as Error).message);
    }
  }

  /** Returns true on success; the slide control then shows "done" and closes the dialog. */
  async function handOver(): Promise<boolean> {
    setBusy(true);
    try {
      const r = await runOp<{ collected: string[] }>("parcel.collect", { member_id: data!.member_id, parcel_ids: [...selected] });
      setDone(r.result.collected);
      return true;
    } catch (e) {
      setError((e as Error).message);
      setConfirming(false);
      return false;
    } finally {
      setBusy(false);
    }
  }

  const found = (
      <Card className={cn("p-5", !data && "flex h-full flex-col")}>
        {error ? <Alert tone="danger" className="mb-4">{error}</Alert> : null}
        {done?.length ? <Alert tone="ok" className="mb-4" title={`${t("parcel.handedOver")}: ${done.length}`}>{done.join(", ")}</Alert> : null}
        {!data ? (
          <div className="grid min-h-[280px] flex-1 place-items-center text-center"><span><ParcelGlyph size={132} className="mx-auto text-brand" /><span className="mx-auto mt-5 block max-w-[28ch] text-[15px] md:text-[18px] leading-snug">{t("parcel.checkEach")}</span></span></div>
        ) : (
          <>
            <SectionTitle title={`${t("parcel.readyFor")} ${data.member_id}`} subtitle={data.student ? `${data.student.display_name}${data.student.room ? ` · ${t("common.room")} ${data.student.room}` : ""}` : t("parcel.unknownMember")} />
            {data.parcels.length === 0 ? (
              <p className="rounded-[16px] bg-muted px-4 py-6 text-center text-[14px] text-muted-foreground">{t("parcel.noneReady")}</p>
            ) : (
              <>
              <p className="mb-3 text-[14px] text-muted-foreground md:text-[16px]">{t("parcel.checkEach")}</p>
              <ul className="grid grid-cols-2 gap-2.5 md:gap-4">
                {data.parcels.map((p, i) =>
                  p.stage === "ready" ? (
                    <ParcelTile key={p.parcel_id} i={i} p={p} title={p.parcel_id} on={selected.has(p.parcel_id)} onPick={() => setSelected((s) => { const n = new Set(s); if (n.has(p.parcel_id)) n.delete(p.parcel_id); else n.add(p.parcel_id); return n; })} />
                  ) : (
                    <ParcelTile key={p.parcel_id} i={i} p={p} title={p.parcel_id} href={`${phone ? "/m" : ""}/parcels/${encodeURIComponent(p.parcel_id)}`} note={t(`stage.${p.stage}`)} />
                  ),
                )}
              </ul>
              </>
            )}
            {data.parcels.some((p) => p.stage === "ready") ? (
              <Button size="xl" className="mt-5 w-full" disabled={!selected.size || !online} onClick={() => setConfirming(true)}>
                <HandHelping className="h-5 w-5" aria-hidden="true" /> {t("parcel.handOver")} ({selected.size})
              </Button>
            ) : null}
          </>
        )}
      </Card>
  );
  const dialog = (
      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>{t("parcel.handOver")}</DialogTitle>
            <DialogDescription>{t("parcel.checkEach")}</DialogDescription>
          </DialogHeader>
          <DialogPanel>
            <p className="text-[15px]">{t("common.memberId")}: <b>{data?.member_id}</b></p>
            <ul className="mt-2 space-y-1">{[...selected].map((id) => <li key={id} className="rounded-[16px] bg-muted px-3 py-2 text-[15px] font-medium">{id}</li>)}</ul>
          </DialogPanel>
          <DialogFooter className="justify-center sm:justify-center">
            {/* React Bits SlideCommit: a deliberate slide, so a parcel is never handed over by a stray tap. */}
            <SlideCommit
              label={`${t("parcel.handOver")} · ${selected.size}`}
              doneLabel={t("common.done")}
              errorLabel={t("common.retry")}
              onConfirm={async () => {
                if (!(await handOver())) throw new Error("hand-over failed");
              }}
              onDone={() => {
                setConfirming(false);
                void find();
              }}
              disabled={busy}
              trackColor="var(--secondary)"
              handleColor="var(--foreground)"
              successColor="var(--success)"
              dangerColor="var(--destructive)"
              width={340}
              height={60}
              radius={999}
            />
          </DialogFooter>
        </DialogPopup>
      </Dialog>
  );

  if (phone) {
    return (
      <>
        <TopBar title={t("parcel.collect")} left={data ? <button type="button" aria-label={t("common.back")} onClick={() => { setData(null); setDone(null); setMember(""); }} className={squareButton}><ArrowLeft className="h-[21px] w-[21px]" aria-hidden="true" /></button> : <Link href="/m/parcels" aria-label={t("common.back")} className={squareButton}><ArrowLeft className="h-[21px] w-[21px]" aria-hidden="true" /></Link>} />
        {data ? (
          <div className="stage-in min-h-0 flex-1 overflow-y-auto pb-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">{found}</div>
        ) : (
          <>
            <section className="stage-in flex min-h-[110px] flex-1 flex-col justify-center rounded-[28px] border border-border bg-card px-5">
              <label htmlFor="cm" className="text-[14px] text-muted-foreground">{t("common.memberId")}</label>
              <input id="cm" value={member} inputMode="none" autoComplete="off" placeholder="AG0137" onChange={(e) => setMember(e.target.value.toUpperCase())} onKeyDown={(e) => e.key === "Enter" && void find()} className="w-full bg-transparent font-display text-[40px] md:text-[clamp(3rem,9dvh,5rem)] leading-[1.1] outline-none placeholder:text-border-strong focus-visible:outline-none" />
              <p role="alert" className="min-h-5 text-[14px] text-destructive">{error}</p>
            </section>
            <div className="mt-2.5 shrink-0"><MemberKeypad value={member} onKey={(k) => { setError(""); setMember((v) => (k === "back" ? v.slice(0, -1) : (v + k).slice(0, 24))); }} /></div>
            {!online ? <Alert tone="warn" className="mt-2.5 shrink-0">{t("common.offlineBlocked")}</Alert> : null}
            <ContinueButton type="button" className="mt-2.5 shrink-0 !h-[clamp(60px,10dvh,84px)]" disabled={!member || !online} onClick={() => void find()}>
              {t("common.next")}
            </ContinueButton>
          </>
        )}
        {dialog}
      </>
    );
  }

  return (
    <div className={cn("grid gap-4 md:grid-cols-2 xl:flex-1 xl:items-stretch", data ? "items-start" : "items-stretch")}>
      <div className="stage-in flex flex-col gap-3">
        <BigEntry id="cm" className="flex-1" label={t("common.memberId")} value={member} placeholder="AG0137" onChange={(v) => { setError(""); setMember(v); }} onEnter={() => void find()} bad={!!error} note={error} />
        <MemberKeypad value={member} onKey={(k) => { setError(""); setMember((v) => (k === "back" ? v.slice(0, -1) : (v + k).slice(0, 24))); }} />
        {!online ? <Alert tone="warn">{t("common.offlineBlocked")}</Alert> : null}
        <ContinueButton type="button" disabled={!member || !online} onClick={() => void find()}>{t("common.next")}</ContinueButton>
      </div>
      <div className="stage-in" style={{ animationDelay: "80ms" }}>{found}</div>
      {dialog}
    </div>
  );
}
