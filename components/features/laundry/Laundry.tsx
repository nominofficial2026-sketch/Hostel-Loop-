"use client";

import { RoomStep } from "./RoomStep";
import { SetupStep } from "./SetupStep";
import { Context, Draft, Mode, PendingResult } from "./types";
import { squareButton } from "@/components/features/home/HomeParts";
import { useSession } from "@/components/providers/SessionProvider";
import { LayerSheet, originOf, type Origin } from "@/components/ui/LayerSheet";
import { Loading } from "@/components/ui/Loading";
import { Alert, Button, Card, EmptyState, PageHeader, Segmented } from "@/components/ui/primitives";
import { cachedGet, clearDraft, loadDraft, saveDraft } from "@/lib/client/offline";
import { useData } from "@/lib/client/useData";
import { usePhone } from "@/lib/client/usePhone";
import { cn } from "@/lib/utils";
import { TopBar } from "@/mobile/components/parts";
import { ArrowDownToLine, ArrowUpFromLine, CheckCircle2, ChevronRight, CircleAlert, CloudOff, DoorOpen, Ellipsis, Layers } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

export function Laundry() {
  const { t, can } = useSession();
  const router = useRouter();
  const params = useSearchParams();
  const initialMode: Mode = params.get("mode") === "return" && can("laundry.return") ? "return" : can("laundry.intake") ? "intake" : "return";
  const [mode, setMode] = useState<Mode>(initialMode);
  const ctx = useData<Context>("/api/data/laundry-context");
  const [directory, setDirectory] = useState<Map<string, { name: string; room: string }>>(new Map());
  const [draft, setDraft] = useState<Draft | null>(null);
  const [restored, setRestored] = useState(false);
  const [done, setDone] = useState<null | { queued: boolean; accepted: number; total: number; pending: PendingResult[]; conflicts: number; room: string }>(null);

  // Member-ID directory for instant names and offline validation (encrypted device cache).
  useEffect(() => {
    void cachedGet<Array<[string, string, string]>>("/api/data/students-cache")
      .then((r) => setDirectory(new Map(r.data.map(([m, n, room]) => [m, { name: n, room }]))))
      .catch(() => undefined);
  }, []);

  // Resume an unfinished room after a refresh, rotation or sign-out.
  useEffect(() => {
    setRestored(false);
    void loadDraft<Draft>(`laundry:${mode}`).then((d) => {
      setDraft(d && d.entries ? d : null);
      setRestored(true);
    });
  }, [mode]);

  const persist = useCallback(
    (next: Draft | null) => {
      setDraft(next);
      if (next) void saveDraft(`laundry:${mode}`, next);
      else void clearDraft(`laundry:${mode}`);
    },
    [mode],
  );

  const phone = usePhone();
  const base = phone ? "/m/laundry" : "/laundry";
  const [links, setLinks] = useState<Origin | null>(null);
  const closeLinks = useCallback(() => setLinks(null), []);
  const switchMode = (m: Mode) => {
    setMode(m);
    setDone(null);
    router.replace(m === "return" ? `${base}?mode=return` : base);
  };

  const modeOptions = [
    ...(can("laundry.intake") ? [{ value: "intake" as Mode, label: t("laundry.intake"), icon: <ArrowDownToLine className="h-4 w-4" aria-hidden="true" /> }] : []),
    ...(can("laundry.return") ? [{ value: "return" as Mode, label: t("laundry.return"), icon: <ArrowUpFromLine className="h-4 w-4" aria-hidden="true" /> }] : []),
  ];

  return (
    <div className={phone ? "flex min-h-0 flex-1 flex-col" : "hl-fade-up fill"}>
      {phone ? (
        draft && !done ? null : (
          <>
            <TopBar title={t("nav.laundry")} right={<button type="button" aria-label={t("m.more")} onClick={(e) => setLinks(originOf(e))} className={squareButton}><Ellipsis className="h-[21px] w-[21px]" aria-hidden="true" /></button>} />
            {modeOptions.length > 1 && !done ? <div className="mb-3 shrink-0"><Segmented full label={t("laundry.title")} value={mode} onChange={switchMode} options={modeOptions} size="lg" /></div> : null}
            <LayerSheet open={!!links} origin={links} onBack={closeLinks} title={t("nav.laundry")}>
              <div className="mx-auto max-w-[480px] space-y-2.5 px-4 pb-10">
                {[{ href: "/laundry/lost", label: t("lost.title") }, ...(can("laundry.view") ? [{ href: "/laundry/cycles", label: t("laundry.progress") }] : [])].map((l) => (
                  <Link key={l.href} href={l.href} className="flex h-[76px] items-center justify-between rounded-[24px] border border-border bg-card px-5 text-[15px] md:text-[18px] font-medium">{l.label} <ChevronRight className="h-5 w-5 text-muted-foreground" aria-hidden="true" /></Link>
                ))}
              </div>
            </LayerSheet>
          </>
        )
      ) : draft && !done ? null : (
      <PageHeader
        title={t("laundry.title")}
        actions={
          <>
            {modeOptions.length > 1 ? <Segmented label={t("laundry.title")} value={mode} onChange={switchMode} options={modeOptions} size="lg" /> : null}
            <Link href="/laundry/lost" className="inline-flex h-11 items-center gap-2 rounded-full border border-border bg-card px-5 text-[14px] font-medium transition-transform active:scale-[0.97]">
              {t("lost.title")}
            </Link>
            {can("laundry.view") ? (
              <Link href="/laundry/cycles" className="inline-flex h-12 items-center gap-2 rounded-full bg-card px-5 text-[14px] font-medium ring-1 ring-border hover:bg-muted">
                <Layers className="h-4 w-4" aria-hidden="true" /> {t("laundry.progress")}
              </Link>
            ) : null}
          </>
        }
      />
      )}
      {ctx.error && !ctx.data ? <Alert tone="danger">{ctx.error.message}</Alert> : null}
      {!ctx.data || !restored ? (
        <Loading />
      ) : ctx.data.cycles.length === 0 ? (
        <EmptyState icon={<Layers className="h-5 w-5" />} title={t("laundry.noCycle")} action={can("laundry.cycle.manage") ? <Link href="/laundry/cycles" className="font-medium underline">Open a cycle</Link> : undefined} />
      ) : ctx.data.floors.length === 0 ? (
        <EmptyState title="No floors are configured for this branch yet." text="A branch administrator adds floors in Branch Settings." />
      ) : done ? (
        <DoneStep done={done} mode={mode} onNext={() => setDone(null)} onBack={() => router.push(phone ? "/m/home" : "/dashboard")} />
      ) : !draft ? (
        <SetupStep key={mode} ctx={ctx.data} onStart={(d) => persist({ ...d, mode, entries: [], attempts: {} })} />
      ) : (
        <RoomStep
          key={`${mode}-${draft.room}`}
          mode={mode}
          draft={draft}
          ctx={ctx.data}
          directory={directory}
          onChange={persist}
          onFinished={(r) => {
            setDone(r);
          }}
        />
      )}
    </div>
  );
}

function DoneStep({ done, mode, onNext, onBack }: { done: { queued: boolean; accepted: number; total: number; pending: PendingResult[]; conflicts: number; room: string }; mode: Mode; onNext: () => void; onBack: () => void }) {
  const { t } = useSession();
  return (
    <Card className="mx-auto max-w-xl p-6 text-center sm:p-8 hl-fade-up">
      <span className={cn("mx-auto grid h-16 w-16 place-items-center rounded-full", done.queued ? "bg-secondary text-foreground" : "bg-success-soft text-success")}>
        {done.queued ? <CloudOff className="h-8 w-8" aria-hidden="true" /> : <CheckCircle2 className="h-8 w-8" aria-hidden="true" />}
      </span>
      <h2 className="mt-4 font-display text-[20px] md:text-[28px] uppercase leading-none">
        {t("common.room")} {done.room}: {done.queued ? t("state.saved_locally") : t("laundry.roomDone")}
      </h2>
      <p className="mt-2 text-[15px] text-muted-foreground">
        {done.queued ? t("laundry.roomSavedOffline") : `${done.accepted} ${t("common.students")} · ${done.total} ${t("common.clothes")} · ${t("state.confirmed")}`}
      </p>
      {done.pending.length ? (
        <div className="mt-5 text-left">
          <Alert tone="warn" title={`${t("laundry.pendingEntries")}: ${done.pending.length}`}>
            <ul className="mt-1 space-y-1">
              {done.pending.map((p) => (
                <li key={p.entry_id} className="flex items-start gap-2">
                  <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    <b>{p.member_id}</b> — {p.code === "RETURN_LOWER" ? t("laundry.lower") : p.code === "RETURN_HIGHER" ? t("laundry.higher") : p.code === "DUPLICATE_IN_CYCLE" ? t("laundry.duplicateBody") : p.message}
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-2">They are still in the room batch. Fix or remove them before confirming again.</p>
          </Alert>
        </div>
      ) : null}
      {done.conflicts ? <Alert tone="danger" className="mt-3 text-left">{done.conflicts} entry(ies) differ from what is already recorded. Both versions are kept and a supervisor will check the physical record.</Alert> : null}
      <p className="mt-6 text-[15px] font-medium">{mode === "intake" ? "Continue to another room?" : "Continue to another room?"}</p>
      <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
        <Button size="xl" onClick={onNext}>
          <DoorOpen className="h-5 w-5" aria-hidden="true" /> {done.pending.length ? "Fix pending entries" : t("laundry.nextRoom")}
        </Button>
        <Button size="xl" variant="outline" onClick={onBack}>
          {t("laundry.finishWork")}
        </Button>
      </div>
    </Card>
  );
}
