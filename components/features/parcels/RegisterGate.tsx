"use client";

import { ParcelRow } from "./types";
import { squareButton } from "@/components/features/home/HomeParts";
import { useSession } from "@/components/providers/SessionProvider";
import { ContinueButton } from "@/components/ui/ContinueButton";
import { LayerSheet, originOf, type Origin } from "@/components/ui/LayerSheet";
import { Alert, Button, Card, MemberKeypad, Select } from "@/components/ui/primitives";
import { BigEntry } from "./parts";
import { ApiError, apiGet, apiUpload, newOperationId, runOp } from "@/lib/client/api";
import { enqueue } from "@/lib/client/offline";
import { useData } from "@/lib/client/useData";
import { usePhone } from "@/lib/client/usePhone";
import { normaliseMemberId } from "@/lib/shared/validation";
import { cn } from "@/lib/utils";
import { TopBar } from "@/mobile/components/parts";
import { ArrowLeft, ArrowRight, CheckCircle2, CloudOff, PackagePlus } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { CameraCapture, type LabelRead } from "./CameraCapture";
import { StageBadge } from "@/components/features/common";

export function RegisterGate() {
  const { t, me, can, online } = useSession();
  const gates = me.settings.gate_locations.split(",").map((s) => s.trim()).filter(Boolean);
  const [gate, setGate] = useState(gates[0] ?? "Security gate");
  const [member, setMember] = useState("");
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [student, setStudent] = useState<string>("");
  const [unidentified, setUnidentified] = useState(false);
  const [photoMissing, setPhotoMissing] = useState(false);
  const [labelText, setLabelText] = useState("");
  const [ocr, setOcr] = useState(""); // text the camera read off the label
  const [layer, setLayer] = useState<{ kind: "noid" | "nocam" | "id"; origin: Origin } | null>(null);
  const phone = usePhone();
  const onRead = (r: LabelRead) => {
    const text = r.text.slice(0, 120);
    setOcr(text);
    if (!labelText) setLabelText(text);
    if (r.memberId && !member) {
      setMember(r.memberId);
      void lookup(r.memberId);
    }
  };
  const [result, setResult] = useState<null | { queued: boolean; parcel_id?: string; member: string; name?: string }>(null);
  const atGate = useData<{ at_gate: ParcelRow[] }>("/api/data/parcels", { pollMs: 30_000 });
  const memberId = normaliseMemberId(member);

  const lookup = useCallback(async (id: string) => {
    setStudent("");
    if (!navigator.onLine) return;
    const s = await apiGet<{ display_name: string; status: string } | null>(`/api/data/student?member=${encodeURIComponent(id)}`).catch(() => null);
    setStudent(s ? (s.status === "active" ? s.display_name : `${s.display_name} (inactive)`) : "not-found");
  }, []);

  // The name appears by itself once a whole ID is typed: no "check" button to find.
  useEffect(() => {
    if (!memberId || student) return;
    const id = setTimeout(() => void lookup(memberId), 700);
    return () => clearTimeout(id);
  }, [memberId, student, lookup]);

  async function register() {
    if ((!unidentified && !memberId) || (unidentified && labelText.trim().length < 2) || (!photo && !photoMissing)) return;
    setBusy(true);
    setError("");
    const operationId = newOperationId();
    const payload: Record<string, unknown> = unidentified
      ? { unidentified: true, label_text: labelText.trim(), gate_location: gate, client_received_at: new Date().toISOString() }
      : { member_id: memberId, gate_location: gate, client_received_at: new Date().toISOString(), ...(ocr ? { label_text: ocr } : {}) };
    if (photoMissing || !photo) payload.photo_missing = true;
    else payload.photo_ref = "pending-upload";
    const queue = async () => {
      await enqueue({ operationId, type: "parcel.register", label: `Parcel for ${unidentified ? labelText : memberId}`, payload, photo: photo ?? undefined, status: navigator.onLine ? "pending" : "saved_locally" });
      setResult({ queued: true, member: unidentified ? `“${labelText}”` : memberId! });
    };
    try {
      if (!navigator.onLine) return await queue();
      if (photo && !photoMissing) {
        const form = new FormData();
        form.append("file", photo, "parcel.jpg");
        form.append("client_key", operationId);
        payload.photo_ref = (await apiUpload<{ ref: string }>("/api/photos", form)).ref;
      }
      const out = await runOp<{ parcel_id: string; display_name: string }>("parcel.register", payload, { operationId });
      setResult({ queued: false, parcel_id: out.result.parcel_id, member: unidentified ? `“${labelText}” (unidentified)` : memberId!, name: out.result.display_name });
      atGate.reload();
    } catch (e) {
      if (e instanceof ApiError && (e.isNetwork || e.retryable)) await queue();
      else setError(e instanceof ApiError && e.code === "UNKNOWN_MEMBER" ? t("parcel.unknownMember") : (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const closeLayer = useCallback(() => setLayer(null), []);
  const reset = () => {
    setResult(null);
    setMember("");
    setPhoto(null);
    setStudent("");
    setError("");
    setUnidentified(false);
    setLabelText("");
    setPhotoMissing(false);
  };

  if (result) {
    return (
      <Card className="m-auto w-full max-w-xl p-6 text-center sm:p-8 hl-fade-up">
        <span className={cn("mx-auto grid h-16 w-16 place-items-center rounded-full", result.queued ? "bg-secondary text-foreground" : "bg-success-soft text-success")}>{result.queued ? <CloudOff className="h-8 w-8" /> : <CheckCircle2 className="h-8 w-8" />}</span>
        <h2 className="mt-4 font-display text-[20px] md:text-[28px] uppercase leading-none">{result.queued ? t("state.saved_locally") : t("parcel.registered")}</h2>
        {result.parcel_id ? (
          <>
            <p className="mt-4 text-[14px] text-muted-foreground">{t("parcel.writeId")}</p>
            <p className="hl-display mt-2 select-all mono rounded-[16px] bg-feature px-4 py-5 text-[34px] font-medium tracking-[0.02em] text-feature-foreground sm:text-[40px]">{result.parcel_id}</p>
          </>
        ) : (
          <Alert tone="info" className="mt-4 text-left">{t("parcel.pendingId")}</Alert>
        )}
        <p className="mt-4 text-[14px]">
          {t("common.memberId")}: <b>{result.member}</b> {result.name ? `· ${result.name}` : ""}
        </p>
        <div className="mt-2 flex justify-center"><StageBadge stage="at_gate" /></div>
        <Button size="xl" className="mt-6 w-full" onClick={reset}>
          <PackagePlus className="h-5 w-5" aria-hidden="true" /> {t("parcel.next")}
        </Button>
      </Card>
    );
  }

  const layers = (
    <>
        <LayerSheet open={layer?.kind === "noid"} origin={layer?.origin ?? null} onBack={() => setLayer(null)} title={t("parcel.noIdTitle")}>
          <div className="mx-auto w-full max-w-[560px] px-4 pb-8 sm:px-6">
            <p className="text-[15px] leading-[1.55] text-muted-foreground">{t("parcel.noIdBody")}</p>
            <label htmlFor="label-text" className="t-cap mt-6 block">{t("parcel.labelText")}</label>
            <textarea id="label-text" rows={3} value={labelText} onChange={(e) => setLabelText(e.target.value.slice(0, 120))} className="mt-2 w-full rounded-[14px] border border-border-strong bg-card px-4 py-3 text-[17px] outline-none transition-[border-color,box-shadow] focus:border-brand focus:shadow-[0_0_0_4px_var(--brand-soft)]" placeholder={t("parcel.labelPlaceholder")} />
            {ocr ? <p className="mt-2 text-[12.5px] text-muted-foreground">{t("parcel.fromCamera")}</p> : null}
            <ContinueButton
              type="button"
              disabled={labelText.trim().length < 2}
              onClick={() => {
                setUnidentified(true);
                setStudent("");
                setLayer(null);
              }}
              className="mt-6"
            >
              {t("parcel.registerUnidentified")}
            </ContinueButton>
          </div>
        </LayerSheet>
        <LayerSheet open={layer?.kind === "nocam"} origin={layer?.origin ?? null} onBack={() => setLayer(null)} title={t("parcel.cameraNotWorking")}>
          <div className="mx-auto w-full max-w-[560px] px-4 pb-8 sm:px-6">
            <p className="text-[15px] leading-[1.55] text-muted-foreground">{t("parcel.noPhotoBody")}</p>
            <ContinueButton
              type="button"
              onClick={() => {
                setPhotoMissing(true);
                setPhoto(null);
                setLayer(null);
              }}
              className="mt-6"
            >
              {t("parcel.continueNoPhoto")}
            </ContinueButton>
          </div>
        </LayerSheet>
    </>
  );
  const canRegister = (!!photo || photoMissing) && (unidentified ? labelText.trim().length >= 2 : !!memberId && student !== "not-found");

  if (phone) {
    const quiet = "h-11 min-w-0 flex-1 truncate rounded-full bg-secondary px-4 text-[14px] font-medium";
    return (
      <>
        <TopBar title={t("parcel.register")} left={<Link href="/m/home" aria-label={t("common.back")} className={squareButton}><ArrowLeft className="h-[21px] w-[21px]" aria-hidden="true" /></Link>} />
        {/* 1 · the photo, as large as the screen allows; the camera also reads the Member ID */}
        <div className="stage-in min-h-[140px] flex-1">
          {photoMissing ? (
            <div className="grid h-full place-items-center rounded-[28px] bg-warning-soft px-6 text-center text-[15px] text-warning">{t("parcel.noPhotoNote")}</div>
          ) : (
            <CameraCapture fill value={photo} onChange={setPhoto} onRead={onRead} />
          )}
        </div>
        {/* 2 · who it is for: opens the keypad as a layer */}
        <button type="button" onClick={(e) => (unidentified ? setUnidentified(false) : setLayer({ kind: "id", origin: originOf(e) }))} className="stage-in mt-2.5 flex shrink-0 items-center justify-between gap-3 rounded-[28px] border border-border bg-card px-5 py-3.5 text-left" style={{ animationDelay: "90ms" }}>
          <span className="min-w-0">
            <span className="block text-[13px] text-muted-foreground">{unidentified ? t("parcel.noIdChip") : t("parcel.recipient")}</span>
            <span className={cn("mt-1 block truncate font-display text-[24px] md:text-[34px] leading-none", !member && !unidentified && "text-border-strong")}>{unidentified ? `“${labelText}”` : member || "AG0137"}</span>
            {student && !unidentified ? <span className={cn("mt-1 block truncate text-[13px]", student === "not-found" ? "text-destructive" : "text-muted-foreground")}>{student === "not-found" ? t("parcel.unknownMember") : student}</span> : null}
          </span>
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-brand text-brand-foreground"><ArrowRight className="h-5 w-5" aria-hidden="true" /></span>
        </button>
        <div className="mt-2.5 flex shrink-0 gap-2">
          {photoMissing ? <button type="button" className={quiet} onClick={() => setPhotoMissing(false)}>{t("parcel.takePhotoInstead")}</button> : !photo ? <button type="button" className={quiet} onClick={(e) => setLayer({ kind: "nocam", origin: originOf(e) })}>{t("parcel.cameraNotWorking")}</button> : null}
          {gates.length > 1 ? <Select aria-label="Gate" value={gate} onChange={(e) => setGate(e.target.value)} className="!h-11 flex-1 !rounded-full">{gates.map((g) => <option key={g}>{g}</option>)}</Select> : null}
        </div>
        {error ? <Alert tone="danger" className="mt-2.5 shrink-0">{error}</Alert> : null}
        <ContinueButton type="button" className="mt-2.5 shrink-0 !h-[clamp(60px,10dvh,84px)]" disabled={!canRegister} loading={busy} onClick={() => void register()}>
          {t("parcel.registerBtn")}
        </ContinueButton>
        <LayerSheet
          open={layer?.kind === "id"}
          origin={layer?.origin ?? null}
          onBack={closeLayer}
          title={t("parcel.recipient")}
          footer={<Button size="xl" className="w-full" disabled={!memberId} onClick={() => { if (memberId) void lookup(memberId); setLayer(null); }}>{t("common.done")}</Button>}
        >
          <div className="mx-auto flex h-full max-w-[480px] flex-col gap-2.5 px-4">
            <div className="flex min-h-[110px] flex-1 flex-col justify-center rounded-[28px] border border-border bg-card px-5">
              <input value={member} inputMode="none" autoComplete="off" aria-label={t("parcel.recipient")} placeholder="AG0137" onChange={(e) => { setMember(e.target.value.toUpperCase()); setStudent(""); }} className="w-full bg-transparent font-display text-[40px] md:text-[clamp(3rem,9dvh,5rem)] leading-[1.1] outline-none placeholder:text-border-strong focus-visible:outline-none" />
            </div>
            <MemberKeypad value={member} onKey={(k) => { setStudent(""); setMember((v) => (k === "back" ? v.slice(0, -1) : (v + k).slice(0, 24))); }} />
            <button type="button" onClick={(e) => setLayer({ kind: "noid", origin: originOf(e) })} className="flex h-14 shrink-0 items-center justify-between rounded-full bg-secondary px-5 text-[15px] font-medium">{t("parcel.unidentified")} <ArrowRight className="h-4 w-4" aria-hidden="true" /></button>
          </div>
        </LayerSheet>
        {layers}
      </>
    );
  }

  const waiting = atGate.data?.at_gate.length ?? 0;
  const strip = "flex h-[68px] [@media(max-height:860px)]:h-14 w-full shrink-0 items-center justify-between gap-3 rounded-full bg-secondary px-6 text-left text-[16px] font-medium transition-transform active:scale-[0.985]";
  return (
    <div className="fill space-y-4">
      {/* Two equal panels: the photo and the ID. Same height, same edges; one button finishes both. */}
      <div className="grid items-stretch gap-4 md:grid-cols-2 xl:flex-1">
        <div className="stage-in flex flex-col gap-3">
          <div className="min-h-[320px] flex-1">
            {photoMissing ? (
              <div className="grid h-full place-items-center rounded-[28px] bg-warning-soft px-8 text-center text-[15px] md:text-[17px] text-warning">{t("parcel.noPhotoNote")}</div>
            ) : (
              <CameraCapture fill value={photo} onChange={setPhoto} onRead={onRead} />
            )}
          </div>
          {photoMissing ? (
            <button type="button" onClick={() => setPhotoMissing(false)} className={strip}>{t("parcel.takePhotoInstead")} <ArrowRight className="h-5 w-5" aria-hidden="true" /></button>
          ) : photo ? null : (
            <button type="button" onClick={(e) => setLayer({ kind: "nocam", origin: originOf(e) })} className={strip}>{t("parcel.cameraNotWorking")} <ArrowRight className="h-5 w-5" aria-hidden="true" /></button>
          )}
        </div>
        <div className="stage-in flex flex-col gap-3" style={{ animationDelay: "80ms" }}>
          {unidentified ? (
            <div className="flex flex-1 flex-col justify-center rounded-[28px] bg-brand-soft px-6">
              <p className="text-[16px] text-brand">{t("parcel.noIdChip")}</p>
              <p className="mt-2 font-display text-[28px] md:text-[40px] leading-[1.1]">“{labelText}”</p>
            </div>
          ) : (
            <>
              <BigEntry id="pm" className="flex-1" label={t("parcel.recipient")} value={member} placeholder="AG0137" bad={student === "not-found"} note={student === "not-found" ? t("parcel.unknownMember") : student} onChange={(v) => { setMember(v); setStudent(""); }} />
              <MemberKeypad value={member} onKey={(k) => { setStudent(""); setMember((v) => (k === "back" ? v.slice(0, -1) : (v + k).slice(0, 24))); }} />
            </>
          )}
          <button type="button" onClick={(e) => (unidentified ? setUnidentified(false) : setLayer({ kind: "noid", origin: originOf(e) }))} className={strip}>{unidentified ? t("common.undo") : t("parcel.unidentified")} <ArrowRight className="h-5 w-5" aria-hidden="true" /></button>
        </div>
      </div>
      {gates.length > 1 ? (
        <Select aria-label="Gate" value={gate} onChange={(e) => setGate(e.target.value)} className="!h-[60px] !rounded-full !px-6">{gates.map((g) => <option key={g}>{g}</option>)}</Select>
      ) : null}
      {layers}
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {!online ? <Alert tone="warn">{t("parcel.pendingId")}</Alert> : null}
      <ContinueButton type="button" disabled={!canRegister} loading={busy} icon={<PackagePlus className="h-7 w-7" />} onClick={() => void register()}>{unidentified ? t("parcel.registerUnidentified") : t("parcel.registerBtn")}</ContinueButton>
      {waiting && can("parcel.batch.create") ? (
        <Link href="/transfers" className="flex h-[76px] items-center gap-4 rounded-full bg-brand-soft pl-3 pr-6 text-[15px] md:text-[18px] font-medium transition-transform active:scale-[0.99]">
          <span className="num grid h-[52px] w-[52px] shrink-0 place-items-center rounded-full bg-brand text-[17px] md:text-[20px] text-brand-foreground">{waiting}</span>
          <span className="flex-1 truncate">{t("transfer.sendBatch")}</span>
          <ArrowRight className="h-5 w-5 text-brand" aria-hidden="true" />
        </Link>
      ) : null}
    </div>
  );
}
