"use client";

import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { CorrectionButton, RoomServerEntries } from "./Corrections";
import { Context, Draft, Mode, PendingResult, entryId } from "./types";
import { squareButton } from "@/components/features/home/HomeParts";
import { useSession } from "@/components/providers/SessionProvider";
import { ContinueButton } from "@/components/ui/ContinueButton";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "@/components/ui/dialog";
import { LayerSheet, originOf, type Origin } from "@/components/ui/LayerSheet";
import { Alert, Button, Card, Keypad, MemberKeypad } from "@/components/ui/primitives";
import { toastManager } from "@/components/ui/toast";
import { BigEntry } from "@/components/features/parcels/parts";
import { ApiError, apiGet } from "@/lib/client/api";
import { submitOperation } from "@/lib/client/submit";
import { useData } from "@/lib/client/useData";
import { usePhone } from "@/lib/client/usePhone";
import { MAX_CLOTHES_PER_STUDENT, normaliseMemberId } from "@/lib/shared/validation";
import { cn } from "@/lib/utils";
import { TopBar } from "@/mobile/components/parts";
import { ArrowLeft, Check, CheckCircle2, ChevronRight, CloudOff, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

export function RoomStep({ mode, draft, ctx, directory, onChange, onFinished }: { mode: Mode; draft: Draft; ctx: Context; directory: Map<string, { name: string; room: string }>; onChange: (d: Draft | null) => void; onFinished: (r: { queued: boolean; accepted: number; total: number; pending: PendingResult[]; conflicts: number; room: string }) => void }) {
  const { t, online, me } = useSession();
  const [phase, setPhase] = useState<"member" | "count">("member");
  const [member, setMember] = useState("");
  const [count, setCount] = useState("");
  const [message, setMessage] = useState<{ tone: "danger" | "warn" | "info"; text: string } | null>(null);
  const [checking, setChecking] = useState(false);
  const [duplicate, setDuplicate] = useState<{ intake_id: string; member_id: string } | null>(null);
  const [differs, setDiffers] = useState<{ higher: boolean; again: boolean } | null>(null);
  const checkAgain = () => {
    setDiffers(null);
    setCount("");
  };
  const [summary, setSummary] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const floor = ctx.floors.find((f) => f.floor_id === draft.floorId);
  const cycle = ctx.cycles.find((c) => c.cycle_id === draft.cycleId);
  const roomEntries = useData<Array<{ intake_id: string; member_id: string; display_name: string; count: number; returned: number | null; recorded_at: string; correctable: boolean; correctable_until: string }>>(`/api/data/room?cycle=${draft.cycleId}&room=${encodeURIComponent(draft.room)}`);

  const phone = usePhone();
  const [batchAt, setBatchAt] = useState<Origin | null>(null);
  const closeBatch = useCallback(() => setBatchAt(null), []);
  useEffect(() => {
    if (!phone) inputRef.current?.focus(); // phones use the keypad on screen, not the system keyboard
  }, [phase, phone]);

  const memberId = normaliseMemberId(member);
  const known = memberId ? directory.get(memberId) : undefined;
  const ready = draft.entries.filter((e) => e.status === "ready");
  const total = ready.reduce((s, e) => s + e.count, 0);

  const resetEntry = () => {
    setMember("");
    setCount("");
    setPhase("member");
    setMessage(null);
  };

  const press = (k: string) => {
    const setter = phase === "member" ? setMember : setCount;
    setter((v) => (k === "back" ? v.slice(0, -1) : phase === "count" && v.length >= 3 ? v : phase === "member" && v.length >= 24 ? v : v + k));
    setMessage(null);
  };

  async function confirmMember() {
    if (!memberId) return setMessage({ tone: "danger", text: "That Member ID is not valid." });
    if (draft.entries.some((e) => e.member_id === memberId)) return setMessage({ tone: "warn", text: "This student is already in this room batch. Remove it below to change it." });
    if (directory.size && !known) setMessage({ tone: "warn", text: t("laundry.unknownMember") });
    if (online) {
      setChecking(true);
      try {
        const status = await apiGet<{ has_intake: boolean; intake_id?: string; returned?: boolean } | null>(`/api/data/intake-status?cycle=${draft.cycleId}&member=${encodeURIComponent(memberId)}`);
        if (mode === "intake" && status?.has_intake) {
          setDuplicate({ intake_id: status.intake_id!, member_id: memberId });
          return;
        }
        if (mode === "return" && !status?.has_intake) return setMessage({ tone: "danger", text: t("laundry.noIntake") });
        if (mode === "return" && status?.returned) return setMessage({ tone: "warn", text: t("laundry.alreadyReturned") });
      } catch (e) {
        if (!(e instanceof ApiError && e.isNetwork)) return setMessage({ tone: "danger", text: (e as Error).message });
      } finally {
        setChecking(false);
      }
    }
    setPhase("count");
  }

  async function addToRoom() {
    const n = Number(count);
    const min = mode === "intake" ? 1 : 0;
    if (!Number.isInteger(n) || n < min || n > MAX_CLOTHES_PER_STUDENT || count === "") return setMessage({ tone: "danger", text: `Enter a number from ${min} to ${MAX_CLOTHES_PER_STUDENT}.` });
    let unchecked = false;
    if (mode === "return") {
      if (online) {
        setChecking(true);
        try {
          const r = await apiGet<{ result: string }>(`/api/data/return-check?cycle=${draft.cycleId}&member=${encodeURIComponent(memberId!)}&count=${n}`);
          if (r.result === "lower" || r.result === "higher") {
            const attempts = (draft.attempts[memberId!] ?? 0) + 1;
            onChange({ ...draft, attempts: { ...draft.attempts, [memberId!]: attempts } });
            return setDiffers({ higher: r.result === "higher", again: attempts >= 2 });
          }
          if (r.result === "no_intake") return setMessage({ tone: "danger", text: t("laundry.noIntake") });
          if (r.result === "already_returned") return setMessage({ tone: "warn", text: t("laundry.alreadyReturned") });
        } catch (e) {
          if (!(e instanceof ApiError && e.isNetwork)) return setMessage({ tone: "danger", text: (e as Error).message });
          unchecked = true;
        } finally {
          setChecking(false);
        }
      } else unchecked = true;
    }
    onChange({ ...draft, entries: [...draft.entries, { entry_id: entryId(), member_id: memberId!, name: known?.name ?? "", count: n, status: "ready", unchecked }] });
    toastManager.add({ title: `${memberId} · ${n} ${t("common.clothes")}`, description: t("common.add"), type: "success", timeout: 1600 });
    resetEntry();
  }

  // Confirmed procedure: after the recount still differs, Inform records the actual count and a
  // lost-clothes report (kept 30 days). Works offline too; the server re-checks on sync.
  async function inform() {
    try {
      const res = await submitOperation<{ difference: number }>(
        "laundry.lost.report",
        { cycle_id: draft.cycleId, floor_id: draft.floorId, room: draft.room, member_id: memberId!, returned_count: Number(count) || 0 },
        { label: `${t("lost.title")} · ${memberId}`, offline: true },
      );
      const n = res.kind === "queued" ? 0 : res.outcome.result.difference;
      toastManager.add({ title: res.kind === "queued" ? t("state.saved_locally") : `${memberId} · ${Math.abs(n)} ${n < 0 ? t("lost.missing") : t("lost.extra")}`, type: "success" });
      setDiffers(null);
      resetEntry();
      roomEntries.reload();
    } catch (e) {
      setDiffers(null);
      setMessage({ tone: "danger", text: (e as Error).message });
    }
  }

  async function confirmRoom() {
    setSubmitting(true);
    const toSend = draft.entries.filter((e) => e.status === "ready");
    const type = mode === "intake" ? "laundry.intake.submitRoom" : "laundry.return.submitRoom";
    try {
      const res = await submitOperation<{ accepted: Array<{ entry_id: string }>; pending: PendingResult[]; conflicts?: unknown[]; total: number }>(
        type,
        { cycle_id: draft.cycleId, floor_id: draft.floorId, room: draft.room, entries: toSend.map((e) => ({ entry_id: e.entry_id, member_id: e.member_id, count: e.count })) },
        { label: `${mode === "intake" ? "Laundry intake" : "Laundry return"} · ${t("common.room")} ${draft.room} · ${toSend.length} ${t("common.students")}`, offline: true },
      );
      if (res.kind === "queued") {
        onChange(null);
        onFinished({ queued: true, accepted: toSend.length, total: toSend.reduce((s, e) => s + e.count, 0), pending: [], conflicts: 0, room: draft.room });
        return;
      }
      const r = res.outcome.result;
      const pendingIds = new Set(r.pending.map((p) => p.entry_id));
      const remaining = draft.entries
        .filter((e) => pendingIds.has(e.entry_id) || e.status === "pending")
        .map((e) => {
          const p = r.pending.find((x) => x.entry_id === e.entry_id);
          return p ? { ...e, status: "pending" as const, code: p.code, reason: p.message } : e;
        });
      onChange(remaining.length ? { ...draft, entries: remaining } : null);
      onFinished({ queued: false, accepted: r.accepted.length, total: r.total, pending: r.pending, conflicts: r.conflicts?.length ?? 0, room: draft.room });
      roomEntries.reload();
    } catch (e) {
      setSummary(false);
      setMessage({ tone: "danger", text: (e as Error).message });
    } finally {
      setSubmitting(false);
    }
  }

  const [leaving, setLeaving] = useState(false);
  const display = phase === "member" ? member : count;
  const leave = () => (draft.entries.length ? setLeaving(true) : onChange(null));

  const batch = (
      <div className="space-y-4">
        <Card className="p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-[18px] md:text-[24px] uppercase leading-none">
              {t("laundry.roomBatch")} · {draft.room}
            </h2>
            <span className="text-[13px] text-muted-foreground">
              {ready.length} · {total} {t("common.clothes")}
            </span>
          </div>
          {draft.entries.length === 0 ? (
            <p className="rounded-[16px] bg-muted px-4 py-6 text-center text-[13.5px] text-muted-foreground">{t("laundry.enterMember")}</p>
          ) : (
            <ul className="space-y-2">
              {draft.entries.map((e) => (
                <li key={e.entry_id} className={cn("flex items-center gap-3 rounded-[16px] px-3 py-2.5", e.status === "pending" ? "bg-danger-soft" : "bg-muted")}>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-display text-[18px] md:text-[24px] leading-none">{e.member_id}</span>
                    <span className={cn("mt-1 block truncate text-[14px]", e.status === "pending" ? "text-destructive" : "text-muted-foreground")}>{e.status === "pending" ? e.reason : e.name || (e.unchecked ? "Will be checked when online" : "")}</span>
                  </span>
                  <span className="font-display text-[24px] md:text-[34px] leading-none">{e.count}</span>
                  <button type="button" onClick={() => onChange({ ...draft, entries: draft.entries.filter((x) => x.entry_id !== e.entry_id) })} className="grid h-9 w-9 place-items-center rounded-full text-muted-foreground hover:bg-black/5" aria-label={`${t("common.remove")} ${e.member_id}`}>
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <Button size={phone ? "xl" : "lg"} className="mt-4 w-full" disabled={ready.length === 0} onClick={() => { setBatchAt(null); setSummary(true); }}>
            {t("laundry.reviewRoom")}
          </Button>
        </Card>
        <RoomServerEntries mode={mode} data={roomEntries.data} reload={roomEntries.reload} staffName={me.name} />
      </div>
  );
  const dialogs = (
    <>
      <ConfirmDialog question={leaving ? { title: t("laundry.leaveTitle"), detail: t("laundry.leaveDetail"), action: t("laundry.leave"), run: () => onChange(null) } : null} onClose={() => setLeaving(false)} />

      {/* The count differs: check again first; from the second time on it can also be saved as it is. */}
      <Dialog open={!!differs} onOpenChange={(o) => !o && checkAgain()}>
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>{t("laundry.diffTitle")}</DialogTitle>
            <DialogDescription>{differs?.again ? t("laundry.stillDiff") : differs?.higher ? t("laundry.higher") : t("laundry.lower")}</DialogDescription>
          </DialogHeader>
          <DialogPanel>
            <div className="flex items-center justify-between rounded-[20px] bg-danger-soft px-5 py-4 text-destructive">
              <span className="font-display text-[22px] leading-none">{memberId}</span>
              <span className="font-display text-[40px] leading-none">{count}</span>
            </div>
          </DialogPanel>
          <DialogFooter>
            {/* First in the page, so Enter counts again instead of saving clothes as missing by habit. */}
            <Button size="xl" className="sm:order-last" onClick={checkAgain}>{t("laundry.checkAgain")}</Button>
            {differs?.again ? <Button size="xl" variant="outline" onClick={() => void inform()}>{differs.higher ? t("laundry.saveExtra") : t("laundry.saveMissing")}</Button> : null}
          </DialogFooter>
        </DialogPopup>
      </Dialog>

      {/* Duplicate Member ID in this cycle → ask whether this is a correction */}
      <Dialog open={!!duplicate} onOpenChange={(o) => !o && setDuplicate(null)}>
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>{t("laundry.duplicateTitle")}</DialogTitle>
            <DialogDescription>
              {duplicate?.member_id}: {t("laundry.duplicateBody")} {t("laundry.isCorrection")}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" size="lg" onClick={() => { setDuplicate(null); resetEntry(); }}>
              {t("laundry.noGoBack")}
            </Button>
            <CorrectionButton intakeId={duplicate?.intake_id ?? ""} onDone={() => { setDuplicate(null); resetEntry(); roomEntries.reload(); }} />
          </DialogFooter>
        </DialogPopup>
      </Dialog>

      {/* One full-screen summary with one Confirm button */}
      <Dialog open={summary} onOpenChange={setSummary}>
        <DialogPopup className="sm:max-w-xl" showCloseButton={!submitting}>
          <DialogHeader>
            <DialogTitle className="text-[18px] md:text-[22px]">{t("laundry.summary")}</DialogTitle>
            <DialogDescription>{mode === "intake" ? t("laundry.intake") : t("laundry.return")} · {cycle?.label}</DialogDescription>
          </DialogHeader>
          <DialogPanel>
            <dl className="grid grid-cols-2 gap-3">
              <SummaryItem label="Branch" value={me.branch.code} />
              <SummaryItem label={t("common.floor")} value={floor?.label ?? ""} />
              <SummaryItem label={t("common.room")} value={draft.room} big />
              <SummaryItem label={t("laundry.studentsEntered")} value={String(ready.length)} big />
              <div className="col-span-2 rounded-[16px] bg-feature p-5 text-feature-foreground">
                <dt className="text-[13px] opacity-70">{t("laundry.totalClothes")}</dt>
                <dd className="hl-display mt-1 text-[34px] md:text-[48px] leading-none">{total}</dd>
              </div>
            </dl>
            {draft.entries.some((e) => e.status === "pending") ? (
              <Alert tone="warn" className="mt-3" title={`${t("laundry.pendingEntries")}: ${draft.entries.filter((e) => e.status === "pending").length}`}>
                These stay on this device and are not submitted until fixed.
              </Alert>
            ) : null}
            {mode === "return" && ready.some((e) => e.unchecked) ? <Alert tone="info" className="mt-3">Some return counts could not be checked offline. The server will check them; any mismatch will come back to you.</Alert> : null}
            {!online ? <Alert tone="info" className="mt-3">{t("laundry.roomSavedOffline")}</Alert> : null}
          </DialogPanel>
          <DialogFooter>
            <Button size="xl" className="w-full" onClick={() => void confirmRoom()} loading={submitting}>
              <CheckCircle2 className="h-5 w-5" aria-hidden="true" /> {t("laundry.confirmRoom")}
            </Button>
          </DialogFooter>
        </DialogPopup>
      </Dialog>
    </>
  );

  if (phone) {
    const memberStep = phase === "member";
    return (
      <>
        <TopBar
          title={`${t("common.room")} ${draft.room}`}
          sub={`${mode === "intake" ? t("laundry.intake") : t("laundry.return")} · ${floor?.label ?? ""}`}
          left={<button type="button" aria-label={t("common.back")} onClick={memberStep ? leave : resetEntry} className={squareButton}><ArrowLeft className="h-[21px] w-[21px]" aria-hidden="true" /></button>}
        />
        {/* What is being typed: grey for the student, blue for the number of clothes. */}
        <section key={phase} className={cn("stage-in flex min-h-[96px] flex-1 flex-col justify-center overflow-hidden rounded-[28px] px-5 py-3", memberStep ? "border border-border bg-card" : "pixel-blue text-white")}>
          <label htmlFor="entry" className={cn("text-[14px]", memberStep && "text-muted-foreground")}>{memberStep ? t("laundry.enterMember") : mode === "intake" ? t("laundry.countClothes") : t("laundry.countReturned")}</label>
          <input id="entry" ref={inputRef} value={display} inputMode="none" autoComplete="off" placeholder={memberStep ? "AG0137" : "0"} aria-describedby="entry-msg" onChange={(e) => (memberStep ? setMember(e.target.value.toUpperCase()) : setCount(e.target.value.replace(/\D/g, "").slice(0, 3)))} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void (memberStep ? confirmMember() : addToRoom()); } }} className={cn("w-full bg-transparent font-display text-[40px] md:text-[clamp(2.8rem,9dvh,5rem)] leading-[1.1] outline-none focus-visible:outline-none", memberStep ? "placeholder:text-border-strong" : "placeholder:text-white/40")} />
          <p className={cn("min-h-5 truncate text-[14px]", memberStep && "text-muted-foreground")}>{memberStep ? known?.name : [memberId, known?.name].filter(Boolean).join(" · ")}</p>
        </section>
        <div id="entry-msg" aria-live="polite" className="shrink-0">
          {message ? <Alert tone={message.tone} className="mt-2">{message.text}</Alert> : null}
          {!online ? <p className="mt-2 flex items-center justify-center gap-2 text-[13px] text-warning"><CloudOff className="h-4 w-4" aria-hidden="true" /> {t("sync.offline")}</p> : null}
        </div>
        <div className="mt-2.5 shrink-0">{memberStep ? <MemberKeypad value={member} onKey={press} disabled={checking} /> : <Keypad onKey={press} disabled={checking} />}</div>
        <ContinueButton type="button" className="mt-2.5 shrink-0 !h-[clamp(60px,10dvh,84px)]" onClick={() => void (memberStep ? confirmMember() : addToRoom())} disabled={checking || (memberStep ? !member : count === "")} loading={checking}>
          {memberStep ? t("common.next") : t("laundry.addToRoom")}
        </ContinueButton>
        <button type="button" onClick={(e) => setBatchAt(originOf(e))} className="mt-2.5 flex h-[clamp(48px,7dvh,60px)] shrink-0 items-center gap-3 rounded-full bg-brand-soft pl-2 pr-5 text-left text-[15px] font-medium">
          <span className="num grid h-9 w-9 place-items-center rounded-full bg-brand text-brand-foreground">{draft.entries.length}</span>
          <span className="flex-1 truncate">{t("laundry.roomBatch")} · {total} {t("common.clothes")}</span>
          <ChevronRight className="h-5 w-5 text-brand" aria-hidden="true" />
        </button>
        <LayerSheet open={!!batchAt} origin={batchAt} onBack={closeBatch} title={`${t("common.room")} ${draft.room}`}>
          <div className="mx-auto max-w-[480px] px-4 pb-10">{batch}</div>
        </LayerSheet>
        {dialogs}
      </>
    );
  }

  const memberStep = phase === "member";
  return (
    <>
      <header className="stage-in mb-5 flex items-center gap-4">
        <button type="button" aria-label={t("common.back")} onClick={memberStep ? leave : resetEntry} className="grid h-14 w-14 shrink-0 place-items-center rounded-full border border-border bg-card transition-transform active:scale-95"><ArrowLeft className="h-6 w-6" aria-hidden="true" /></button>
        <div className="min-w-0">
          <h1 className="t-title truncate">{t("common.room")} {draft.room}</h1>
          <p className="mt-1.5 truncate text-[16px] text-muted-foreground">{[mode === "intake" ? t("laundry.intake") : t("laundry.return"), floor?.label, cycle?.label].filter(Boolean).join(" · ")}</p>
        </div>
      </header>
      <div className="grid items-start gap-4 md:grid-cols-2 xl:flex-1 xl:items-stretch">
        <div className="flex flex-col gap-3">
          <BigEntry
            key={phase}
            id="entry"
            className="stage-in xl:flex-1"
            blue={!memberStep}
            inputRef={inputRef}
            numeric={!memberStep}
            label={memberStep ? t("laundry.enterMember") : mode === "intake" ? t("laundry.countClothes") : t("laundry.countReturned")}
            value={display}
            placeholder={memberStep ? "AG0137" : "0"}
            onChange={(v) => (memberStep ? setMember(v) : setCount(v.replace(/\D/g, "").slice(0, 3)))}
            onEnter={() => void (memberStep ? confirmMember() : addToRoom())}
            note={memberStep ? known?.name : [memberId, known?.name].filter(Boolean).join(" · ")}
          />
          <div aria-live="polite" className="empty:-mt-3">
            {message ? <Alert tone={message.tone}>{message.text}</Alert> : null}
            {!online ? <p className="flex items-center justify-center gap-2 text-[14px] text-warning"><CloudOff className="h-4 w-4" aria-hidden="true" /> {t("sync.offline")}</p> : null}
          </div>
          {memberStep ? <MemberKeypad value={member} onKey={press} disabled={checking} /> : <Keypad onKey={press} disabled={checking} />}
          <ContinueButton type="button" disabled={memberStep ? !member : count === ""} loading={checking} icon={memberStep ? undefined : <Check className="h-7 w-7" />} onClick={() => void (memberStep ? confirmMember() : addToRoom())}>{memberStep ? t("common.next") : t("laundry.addToRoom")}</ContinueButton>
        </div>
        {batch}
      </div>
      {dialogs}
    </>
  );
}

function SummaryItem({ label, value, big }: { label: string; value: string; big?: boolean }) {
  return (
    <div className="rounded-[16px] bg-muted px-4 py-3">
      <dt className="text-[12.5px] text-muted-foreground">{label}</dt>
      <dd className={cn("mt-0.5 font-medium", big ? "hl-display text-[20px] md:text-[28px] leading-tight" : "text-[16px]")}>{value}</dd>
    </div>
  );
}
