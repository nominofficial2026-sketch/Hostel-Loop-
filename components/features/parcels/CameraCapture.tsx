"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, Check, RefreshCw, ScanText, ShieldCheck, Smartphone } from "lucide-react";
import { useSession } from "@/components/providers/SessionProvider";
import { LayerSheet, originOf, type Origin } from "@/components/ui/LayerSheet";
import { cropTo, findSubject, readLabel, smoothBox, type Box } from "@/lib/client/vision";
import { cn } from "@/lib/utils";

export type LabelRead = { text: string; memberId: string | null };
type Stage = "ask" | "starting" | "live" | "review" | "blocked";

/**
 * Parcel photo, the way a phone camera feels:
 *  tap the tile → a full-screen camera grows out of it (back arrow, no scrolling);
 *  first time, the app's own card explains why it needs the camera before the browser asks;
 *  live, a blue frame tracks the parcel; the shutter crops the photo to that frame;
 *  the label is read on the device and a Member ID like AG0137 is picked out for the form.
 * If the camera is blocked or missing, the phone's own camera app is offered instead.
 */
export function CameraCapture({ value, onChange, onRead, fill }: { value: Blob | null; onChange: (b: Blob | null) => void; onRead?: (r: LabelRead) => void; /** take the parent's full height (phone) */ fill?: boolean }) {
  const { t } = useSession();
  const [open, setOpen] = useState(false);
  const [origin, setOrigin] = useState<Origin | null>(null);
  const [stage, setStage] = useState<Stage>("ask");
  const [preview, setPreview] = useState("");
  const [shot, setShot] = useState<{ blob: Blob; url: string } | null>(null);
  const [read, setRead] = useState<LabelRead | null>(null);
  const [progress, setProgress] = useState(0);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const boxRef = useRef<Box | null>(null);
  const [frame, setFrame] = useState<{ left: number; top: number; width: number; height: number } | null>(null);

  useEffect(() => {
    if (!value) {
      setPreview("");
      return;
    }
    const url = URL.createObjectURL(value);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [value]);

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((tr) => tr.stop());
    streamRef.current = null;
  }, []);
  useEffect(() => () => stop(), [stop]);

  const start = useCallback(async () => {
    setStage("starting");
    if (!navigator.mediaDevices?.getUserMedia) return setStage("blocked");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1440 } }, audio: false });
      streamRef.current = stream;
      setStage("live");
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => undefined);
        }
      });
    } catch {
      setStage("blocked");
    }
  }, []);

  // Open: skip our permission card if the camera was already allowed.
  const openCamera = async (o: Origin) => {
    setOrigin(o);
    setShot(null);
    setRead(null);
    setOpen(true);
    let granted = false;
    try {
      const status = await navigator.permissions?.query({ name: "camera" as PermissionName });
      granted = status?.state === "granted";
    } catch {
      /* Safari: no camera permission query — show our card */
    }
    if (granted) void start();
    else setStage("ask");
  };

  const close = useCallback(() => {
    stop();
    setOpen(false);
  }, [stop]);

  // Live tracking: a few readings a second, eased so the blue frame glides.
  useEffect(() => {
    if (stage !== "live") return;
    const id = setInterval(() => {
      const v = videoRef.current;
      if (!v || !v.videoWidth) return;
      const box = (boxRef.current = smoothBox(boxRef.current, findSubject(v, v.videoWidth, v.videoHeight)));
      if (!box) return setFrame(null);
      // Map the box (fractions of the video) onto the full-screen, cover-cropped preview.
      const s = Math.max(v.clientWidth / v.videoWidth, v.clientHeight / v.videoHeight);
      const ox = (v.clientWidth - v.videoWidth * s) / 2;
      const oy = (v.clientHeight - v.videoHeight * s) / 2;
      setFrame({ left: ox + box.x * v.videoWidth * s, top: oy + box.y * v.videoHeight * s, width: box.w * v.videoWidth * s, height: box.h * v.videoHeight * s });
    }, 140);
    return () => clearInterval(id);
  }, [stage]);

  async function shutter() {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return;
    const blob = await cropTo(v, v.videoWidth, v.videoHeight, boxRef.current);
    stop();
    setShot({ blob, url: URL.createObjectURL(blob) });
    setStage("review");
    setProgress(0);
    try {
      setRead(await readLabel(blob, setProgress));
    } catch {
      setRead({ text: "", memberId: null });
    }
  }

  function usePhoto() {
    if (!shot) return;
    onChange(shot.blob);
    if (read) onRead?.(read);
    close();
  }

  async function fromSystemCamera(file: File | undefined) {
    if (!file) return;
    const bmp = await createImageBitmap(file).catch(() => null);
    if (!bmp) return;
    const blob = await cropTo(bmp, bmp.width, bmp.height, findSubject(bmp, bmp.width, bmp.height));
    setShot({ blob, url: URL.createObjectURL(blob) });
    setStage("review");
    try {
      setRead(await readLabel(blob, setProgress));
    } catch {
      setRead({ text: "", memberId: null });
    }
  }

  return (
    <>
      {/* The tile in the form */}
      {value && preview ? (
        <div className={cn("relative overflow-hidden border border-border", fill ? "h-full rounded-[28px]" : "rounded-[14px]")}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={preview} alt="Parcel photo" className={cn("w-full bg-[#0b0b0c] object-cover", fill ? "h-full" : "aspect-[4/3]")} />
          <button type="button" onClick={(e) => void openCamera(originOf(e))} className="absolute bottom-3 right-3 inline-flex h-11 items-center gap-2 rounded-full bg-background/90 px-4 text-[14px] font-medium backdrop-blur transition-transform active:scale-95">
            <RefreshCw className="h-4 w-4" /> {t("parcel.retake")}
          </button>
        </div>
      ) : (
        <button type="button" onClick={(e) => void openCamera(originOf(e))} className={cn("group relative grid w-full place-items-center overflow-hidden bg-[#0b0b0c] text-white transition-transform active:scale-[0.99]", fill ? "h-full rounded-[28px]" : "aspect-[4/3] rounded-[14px]")}>
          <span className="flex flex-col items-center gap-3">
            <span className="grid h-16 w-16 place-items-center rounded-full bg-white/10 transition-colors group-hover:bg-brand"><Camera className="h-7 w-7" /></span>
            <span className="text-[15px] font-medium">{t("parcel.takePhoto")}</span>
            <span className="text-[12.5px] text-white/60">{t("cam.tileHint")}</span>
          </span>
        </button>
      )}

      {/* The camera layer */}
      <LayerSheet open={open} origin={origin} onBack={close} tone="dark" title={stage === "review" ? t("cam.check") : t("cam.title")}>
        {stage === "ask" || stage === "starting" ? (
          <div className="grid min-h-full place-items-center px-6 pb-10">
            <div className="cam-card w-full max-w-[380px] rounded-[22px] bg-white/[0.06] p-7 text-center ring-1 ring-white/10">
              <span className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-brand"><Camera className="h-7 w-7 text-white" /></span>
              <h3 className="mt-5 font-display text-[20px] md:text-[28px] uppercase leading-none">{t("cam.allowTitle")}</h3>
              <p className="mt-3 text-[14.5px] leading-[1.5] text-white/70">{t("cam.allowBody")}</p>
              <p className="mt-3 flex items-center justify-center gap-2 text-[12.5px] text-white/55"><ShieldCheck className="h-4 w-4" /> {t("cam.private")}</p>
              <button type="button" onClick={() => void start()} disabled={stage === "starting"} className="mt-6 h-14 w-full rounded-full bg-white text-[16px] font-medium text-[#0b0b0c] transition-transform active:scale-[0.98] disabled:opacity-60">
                {stage === "starting" ? t("cam.starting") : t("cam.allow")}
              </button>
              <button type="button" onClick={close} className="mt-2 h-12 w-full rounded-full bg-white/10 text-[14.5px] font-medium text-white/80">{t("cam.notNow")}</button>
            </div>
          </div>
        ) : stage === "blocked" ? (
          <div className="grid min-h-full place-items-center px-6 pb-10">
            <div className="cam-card w-full max-w-[400px] rounded-[22px] bg-white/[0.06] p-7 ring-1 ring-white/10">
              <h3 className="font-display text-[19px] md:text-[26px] uppercase leading-none">{t("cam.blockedTitle")}</h3>
              <p className="mt-3 text-[14.5px] leading-[1.5] text-white/70">{t("cam.blockedBody")}</p>
              <label className="mt-6 flex h-14 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-white text-[16px] font-medium text-[#0b0b0c]">
                <Smartphone className="h-5 w-5" /> {t("cam.useSystem")}
                <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => void fromSystemCamera(e.target.files?.[0])} />
              </label>
              <button type="button" onClick={() => void start()} className="mt-2 h-12 w-full rounded-full bg-white/10 text-[14.5px] font-medium">{t("common.retry")}</button>
            </div>
          </div>
        ) : stage === "live" ? (
          <div className="relative h-full min-h-[60vh]">
            <video ref={videoRef} muted playsInline className="absolute inset-0 h-full w-full object-cover" aria-label="Live camera" />
            {frame ? (
              <div className="track-frame pointer-events-none absolute rounded-[14px] border-2 border-brand transition-[left,top,width,height] duration-150 ease-out" style={frame} aria-hidden="true">
                {["-left-[3px] -top-[3px] border-l-4 border-t-4 rounded-tl-[14px]", "-right-[3px] -top-[3px] border-r-4 border-t-4 rounded-tr-[14px]", "-left-[3px] -bottom-[3px] border-l-4 border-b-4 rounded-bl-[14px]", "-right-[3px] -bottom-[3px] border-r-4 border-b-4 rounded-br-[14px]"].map((c) => (
                  <span key={c} className={cn("absolute h-7 w-7 border-white", c)} />
                ))}
              </div>
            ) : null}
            <p className="absolute inset-x-0 top-4 text-center text-[13.5px] text-white/85 [text-shadow:0_1px_8px_rgba(0,0,0,0.6)]">{t("cam.fit")}</p>
            <div className="absolute inset-x-0 bottom-0 flex justify-center pb-[max(28px,env(safe-area-inset-bottom))] pt-10">
              <button type="button" onClick={() => void shutter()} aria-label={t("parcel.takePhoto")} className="grid h-[78px] w-[78px] place-items-center rounded-full border-4 border-white/90 transition-transform active:scale-90">
                <span className="h-[60px] w-[60px] rounded-full bg-white" />
              </button>
            </div>
          </div>
        ) : (
          <div className="grid gap-6 px-4 pb-8 sm:px-6 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] md:items-start">
            {shot ? (
              <div className="cam-shot relative overflow-hidden rounded-[18px] ring-2 ring-brand">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={shot.url} alt="Parcel photo, cropped to the parcel" className="max-h-[56vh] w-full bg-black object-contain" />
              </div>
            ) : null}
            <div className="cam-read">
              <p className="flex items-center gap-2 text-[13px] uppercase tracking-[0.1em] text-white/60"><ScanText className="h-4 w-4" /> {t("cam.labelText")}</p>
              {read ? (
                <>
                  {read.memberId ? (
                    <p className="mt-3 inline-flex items-center gap-2 rounded-full bg-brand px-4 py-2 text-[15px] font-medium"><Check className="h-4 w-4" /> {t("common.memberId")}: {read.memberId}</p>
                  ) : null}
                  <p className="mt-3 text-[15px] leading-[1.55] text-white/85">{read.text || t("cam.noText")}</p>
                </>
              ) : (
                <div className="mt-3">
                  <p className="text-[14.5px] text-white/70">{t("cam.reading")}</p>
                  <span className="mt-3 block h-1 w-full overflow-hidden rounded-full bg-white/10"><span className="block h-full bg-brand transition-[width] duration-300" style={{ width: `${Math.max(8, progress * 100)}%` }} /></span>
                </div>
              )}
              <div className="mt-7 grid gap-2">
                <button type="button" onClick={usePhoto} className="h-14 rounded-full bg-white text-[16px] font-medium text-[#0b0b0c] transition-transform active:scale-[0.98]">{t("cam.use")}</button>
                <button type="button" onClick={() => void start()} className="h-12 rounded-full bg-white/10 text-[14.5px] font-medium">{t("parcel.retake")}</button>
              </div>
            </div>
          </div>
        )}
      </LayerSheet>
    </>
  );
}
