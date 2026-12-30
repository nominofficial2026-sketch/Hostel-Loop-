"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Check, FileKey2, FolderOpen, Loader2, RotateCw, Wifi } from "lucide-react";
import TechText from "@/components/reactbits/TechText";
import BlurText from "@/components/reactbits/BlurText";
import { BlobCurtain } from "@/components/brand/BlobCurtain";
import { BlobOcean } from "@/components/brand/BlobOcean";
import { PinPad } from "@/components/features/sign-in/PinPad";
import { bootRemainingMs } from "@/components/shell/BootSplash";
import { ContinueButton } from "@/components/ui/ContinueButton";
import { Field, Input, TimeSelect } from "@/components/ui/primitives";
import { ApiError, apiGet, apiPost } from "@/lib/client/api";
import { readKeyFile, suggestBranchCode, suggestStaffId } from "@/lib/client/google-key";
import { pinProblems } from "@/lib/shared/pin";
import { cn } from "@/lib/utils";
import { Answer, CopyLine, Quiet, StepBars, Tap, Todo, Typed, useCopy } from "./SetupParts";

type Step = "keys" | "connect" | "storage" | "admin" | "test" | "live";
interface Status {
  mode: "setup" | "testing" | "live";
  step: Step;
  access: boolean;
  adminExists: boolean;
  /** Address only this computer can open; present until setup has been started. */
  start?: string;
  redirectUri?: string;
  google?: { clientId: string; email: string | null; connected: boolean } | null;
  storage?: { folderUrl: string } | null;
  lan?: string[];
}

/** Every card, in order. The server decides the step; the cards inside a step are remembered here. */
const CARDS = {
  keys: ["project", "drive", "sheets", "kind", "screen", "publish", "key", "file"],
  connect: ["connect"],
  storage: ["storage"],
  admin: ["name", "staffId", "pin", "pin2", "branch", "times"],
  test: ["ready"],
  live: ["ready"],
} as const satisfies Record<Step, readonly string[]>;
type Card = (typeof CARDS)[Step][number];
const STEP_NO: Record<Step, number> = { keys: 1, connect: 2, storage: 3, admin: 4, test: 5, live: 5 };
const ALL: Card[] = [...CARDS.keys, ...CARDS.connect, ...CARDS.storage, ...CARDS.admin, ...CARDS.test];
const REMEMBER = "hl_setup_card";
const CLOUD = "https://console.cloud.google.com";
const EASE = [0.32, 0.72, 0, 1] as const;

const GOOGLE_MARK = (
  <svg viewBox="0 0 48 48" className="h-8 w-8" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" /><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" /><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" /><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" /></svg>
);

/**
 * First thing anyone sees on a new install: set-up, one small card at a time, one big button on
 * each. Same page as sign-in (name, card, ocean). The water rises as the steps get done.
 */
export function Setup() {
  const [s, setS] = useState<Status | null>(null);
  const [card, setCard] = useState<Card>("project");
  const [gmail, setGmail] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [redoKey, setRedoKey] = useState(false); // changing a saved Google key
  const [opened, setOpened] = useState<Card | null>(null); // Google's page is open for this card
  const [typing, setTyping] = useState(false);
  const [keys, setKeys] = useState({ client_id: "", client_secret: "" });
  const [made, setMade] = useState(false);
  const [link, setLink] = useState("");
  const [local, setLocal] = useState(false);
  const [f, setF] = useState({ display_name: "", login_id: "", pin: "", branch_name: "", branch_code: "", timezone: "Asia/Kolkata", transfer_cutoff: "17:30", collection_start: "18:00", collection_end: "20:00" });
  const [view, setView] = useState({ w: 0, h: 0 });
  const [arrived, setArrived] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [, copy] = useCopy();

  const load = useCallback(async () => {
    try {
      const next = await apiGet<Status>("/api/setup");
      if (next.mode === "live" || (next.adminExists && !next.access)) {
        window.location.replace("/sign-in");
        return;
      }
      const cards = CARDS[next.step] as readonly Card[];
      let saved = "";
      try {
        const m = JSON.parse(localStorage.getItem(REMEMBER) ?? "{}") as { card?: string; gmail?: boolean };
        saved = m.card ?? "";
        if (m.gmail === false) setGmail(false);
      } catch {
        /* storage blocked: start the step from its first card */
      }
      // Names and PINs are never stored, so the administrator step always starts at its first card.
      setCard(next.step === "keys" && cards.includes(saved as Card) ? (saved as Card) : cards[0]);
      setRedoKey(false);
      setMade(false);
      setS(next);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    setLocal(["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname));
    const q = new URLSearchParams(window.location.search);
    const google = q.get("google");
    if (google && google !== "connected") setError(google);
    if (q.get("link") === "expired") setError("That link is old. Press Start again.");
    if (q.toString()) window.history.replaceState(null, "", "/setup");
    void load();
    const fit = () => setView({ w: window.innerWidth, h: window.innerHeight });
    fit();
    window.addEventListener("resize", fit);
    const id = setTimeout(() => setArrived(true), bootRemainingMs());
    return () => {
      clearTimeout(id);
      window.removeEventListener("resize", fit);
    };
  }, [load]);

  const go = (next: Card, isGmail = gmail) => {
    setError("");
    setOpened(null);
    setTyping(false);
    setCard(next);
    try {
      localStorage.setItem(REMEMBER, JSON.stringify({ card: next, gmail: isGmail }));
    } catch {
      /* storage blocked */
    }
  };

  const run = async (fn: () => Promise<unknown>, onError?: (e: unknown) => void) => {
    setBusy(true);
    setError("");
    try {
      await fn();
      await load();
    } catch (e) {
      setError((e as Error).message);
      onError?.(e);
    } finally {
      setBusy(false);
    }
  };
  const saveKeys = (k: { client_id: string; client_secret: string }) => run(() => apiPost("/api/setup/google-app", k));

  const step: Step = redoKey ? "keys" : (s?.step ?? "keys");
  const cards = CARDS[step] as readonly Card[];
  const at = Math.max(0, cards.indexOf(card));
  const started = !!s?.access;
  const progress = started ? (ALL.indexOf(card) + 1) / ALL.length : 0;

  const backTo = (): (() => void) | null => {
    if (!started || busy) return null;
    if (at > 0) return () => go(card === "key" && !gmail ? "screen" : cards[at - 1]);
    if (step === "connect") return () => { setRedoKey(true); go("file"); };
    return null;
  };

  /** Google cards have one button: first it opens Google, then the same place says "I did it". */
  const google = (url: string, next: Card, open: ReactNode = "Open Google", before?: () => void) => {
    const visit = () => {
      before?.();
      window.open(url, "_blank", "noopener,noreferrer");
      setOpened(card);
    };
    return opened === card ? (
      <div className="space-y-3">
        <ContinueButton type="button" onClick={() => go(next)} icon={<Check className="h-6 w-6" />}>I did it</ContinueButton>
        <Quiet onClick={visit}>Open Google again</Quiet>
      </div>
    ) : (
      <ContinueButton type="button" onClick={visit}>{open}</ContinueButton>
    );
  };

  const form = (ok: boolean, next: () => void, fields: ReactNode, label = "Continue") => (
    <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); if (ok) next(); }}>
      {fields}
      <ContinueButton type="submit" disabled={!ok} loading={busy}>{label}</ContinueButton>
    </form>
  );

  // ------------------------------------------------------------------ the cards
  let title = "";
  let lead: ReactNode = null;
  let body: ReactNode = null;

  if (!s) {
    title = error ? "No answer yet" : "One moment";
    body = error ? <ContinueButton type="button" icon={<RotateCw className="h-6 w-6" />} onClick={() => { setError(""); void load(); }}>Try again</ContinueButton> : <Loader2 className="mx-auto my-8 h-7 w-7 animate-spin text-muted-foreground" />;
  } else if (!started && local && s.start) {
    title = "Let's get started";
    lead = "We go one small step at a time. You need the hostel's Google account.";
    body = <ContinueButton href={s.start}>Start</ContinueButton>;
  } else if (!started) {
    title = "Go to the main computer";
    lead = "Hostel Loop is not set up yet. Open it on the computer where it runs and press Start there.";
    body = form(/code=[\w-]{8,}/.test(link), () => { window.location.replace(`/api/setup/enter?code=${/code=([\w-]+)/.exec(link)?.[1] ?? ""}`); }, (
      <Field label="Running online? Paste the set-up link" hint="It is in the server's log and has “code=” in it." htmlFor="lk"><Input id="lk" value={link} onChange={(e) => setLink(e.target.value)} autoComplete="off" spellCheck={false} /></Field>
    ), "Open");
  } else {
    switch (card) {
      case "project":
        title = "Make a place in Google";
        lead = "Google opens in a new tab. Sign in with the hostel's account, then come back here.";
        body = <><Todo items={[<>Type <Typed>Hostel Loop</Typed> as the name</>, <>Press <Tap>Create</Tap></>]} />{google(`${CLOUD}/projectcreate`, "drive")}</>;
        break;
      case "drive":
      case "sheets": {
        const name = card === "drive" ? "Google Drive" : "Google Sheets";
        title = `Turn on ${name}`;
        lead = card === "drive" ? "Photos of parcels are kept in Drive." : "All records are kept in Sheets.";
        body = <><Todo items={[<>At the top, check that it says <b className="font-medium">Hostel Loop</b></>, <>Press <Tap>Enable</Tap></>]} />{google(`${CLOUD}/apis/library/${card}.googleapis.com`, card === "drive" ? "sheets" : "kind")}</>;
        break;
      }
      case "kind":
        title = "Which email is it?";
        lead = "Look at the end of the hostel's Google email.";
        body = (
          <div className="space-y-3">
            <Answer title="It ends with @gmail.com" sub="A normal Google account" onClick={() => { setGmail(true); go("screen", true); }} />
            <Answer title="It ends with something else" sub="For example the school's own name" onClick={() => { setGmail(false); go("screen", false); }} />
          </div>
        );
        break;
      case "screen":
        title = "Name the app";
        lead = "Google asks a few short questions.";
        body = <><Todo items={[<>Press <Tap>Get started</Tap></>, <>App name: <Typed>Hostel Loop</Typed>. Choose your email. Press <Tap>Next</Tap></>, <>Choose <Tap>{gmail ? "External" : "Internal"}</Tap> and press <Tap>Next</Tap></>, <>Type your email. Press <Tap>Next</Tap></>, <>Tick the box, then <Tap>Continue</Tap> and <Tap>Create</Tap></>]} />{!gmail ? <p className="text-[13.5px] leading-[1.5] text-muted-foreground">Is “Internal” grey? Press Back and choose @gmail.com instead.</p> : null}{google(`${CLOUD}/auth/overview`, gmail ? "publish" : "key")}</>;
        break;
      case "publish":
        title = "Keep it switched on";
        lead = "Without this, Google stops the app after 7 days.";
        body = <><Todo items={[<>Press <Tap>Publish app</Tap></>, <>If Google asks again, press <Tap>Confirm</Tap></>, <>It now says <b className="font-medium">In production</b></>]} />{google(`${CLOUD}/auth/audience`, "key")}</>;
        break;
      case "key":
        title = "Make the key";
        lead = "The button copies this address for you. You paste it in Google.";
        body = <>{s.redirectUri ? <CopyLine value={s.redirectUri} /> : null}<Todo items={[<>Press <Tap>Create client</Tap></>, <>Application type: <Tap>Web application</Tap></>, <>Under “Authorized redirect URIs” press <Tap>Add URI</Tap> and paste</>, <>Press <Tap>Create</Tap></>, <>Press <Tap>Download JSON</Tap> before you close the box</>]} />{google(`${CLOUD}/auth/clients`, "file", "Copy and open Google", () => copy(s.redirectUri ?? ""))}</>;
        break;
      case "file":
        title = "Give me the key";
        lead = <>Choose the file you just downloaded. Its name starts with <b className="font-medium text-foreground">client_secret</b>.</>;
        body = typing ? (
          form(keys.client_id.trim().length > 9 && keys.client_secret.trim().length > 9, () => void saveKeys(keys), (
            <>
              <Field label="Client ID" htmlFor="cid"><Input id="cid" value={keys.client_id} onChange={(e) => setKeys({ ...keys, client_id: e.target.value })} autoComplete="off" spellCheck={false} /></Field>
              <Field label="Client secret" htmlFor="cs"><Input id="cs" type="password" value={keys.client_secret} onChange={(e) => setKeys({ ...keys, client_secret: e.target.value })} autoComplete="off" /></Field>
            </>
          ), "Save")
        ) : (
          <div className="space-y-3">
            <input
              ref={fileRef}
              type="file"
              accept=".json,application/json"
              className="sr-only"
              tabIndex={-1}
              aria-label="Key file"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                void file.text().then((text) => {
                  const k = readKeyFile(text, s.redirectUri);
                  if (k.ok) void saveKeys({ client_id: k.client_id, client_secret: k.client_secret });
                  else setError(k.problem);
                });
              }}
            />
            <ContinueButton type="button" loading={busy} icon={<FileKey2 className="h-6 w-6" />} onClick={() => fileRef.current?.click()}>Choose the file</ContinueButton>
            <Quiet onClick={() => { setError(""); setTyping(true); }}>No file? Type it in</Quiet>
          </div>
        );
        break;
      case "connect":
        title = "Sign in with Google";
        lead = "Use the hostel's account, not your own. If Google shows a box about Drive, tick it.";
        body = <><p className="rounded-[14px] bg-secondary px-4 py-3 text-[14px] leading-[1.5]">Hostel Loop can only see the files it makes itself. It cannot see your other files or email.</p><ContinueButton href="/api/setup/google/start" leading={GOOGLE_MARK}>Sign in with Google</ContinueButton></>;
        break;
      case "storage": {
        const off = /Sheets is still/.test(error) ? "sheets" : /Drive is still/.test(error) ? "drive" : null;
        title = made ? "All made" : "Make my files";
        lead = <>One press makes these in the Drive of <b className="font-medium text-foreground">{s.google?.email || "your Google account"}</b>. Nobody else can see them.</>;
        body = (
          <>
            <ul className="space-y-2.5">
              {["A folder called Hostel Loop", "Sheets for all the records", "A private folder for photos"].map((label, i) => (
                <li key={label} className="flex items-center gap-3 text-[15px]">
                  <span className={cn("grid h-7 w-7 place-items-center rounded-full transition-colors duration-300", made ? "bg-brand text-brand-foreground" : "bg-secondary")} style={{ transitionDelay: `${i * 160}ms` }}>{made ? <Check className="h-4 w-4" strokeWidth={2.5} /> : null}</span>
                  {label}
                </li>
              ))}
            </ul>
            <ContinueButton type="button" loading={busy} onClick={() => void run(async () => {
              await apiPost("/api/setup/storage", {});
              setMade(true);
              await new Promise((r) => setTimeout(r, 1400)); // long enough to see the ticks
            })}>{busy ? (made ? "Done" : "Making them…") : "Make my files"}</ContinueButton>
            {off ? <Quiet onClick={() => window.open(`${CLOUD}/apis/library/${off}.googleapis.com`, "_blank", "noopener,noreferrer")}>{off === "sheets" ? "Turn on Google Sheets" : "Turn on Google Drive"}</Quiet> : null}
            {/key|Sign in with Google again/i.test(error) ? <Quiet onClick={() => { setRedoKey(true); go("file"); }}>Change the key</Quiet> : null}
          </>
        );
        break;
      }
      case "name":
        title = "What is your name?";
        lead = "You will be the first administrator. You add everyone else later.";
        body = form(f.display_name.trim().length > 0, () => { setF((c) => ({ ...c, login_id: c.login_id || suggestStaffId(c.display_name) })); go("staffId"); }, <Input key="name" aria-label="Your name" autoFocus className="!h-[64px] !text-[18px]" value={f.display_name} maxLength={120} autoComplete="name" onChange={(e) => setF({ ...f, display_name: e.target.value })} />);
        break;
      case "staffId":
        title = "Your Staff ID";
        lead = "You type this to sign in. Keep it, or change it.";
        body = form(/^[a-z0-9._-]{3,40}$/.test(f.login_id), () => go("pin"), <Field label="Letters, numbers and dots" htmlFor="sid"><Input id="sid" autoFocus className="!h-[64px] !text-[18px]" value={f.login_id} autoCapitalize="none" autoComplete="username" spellCheck={false} onChange={(e) => setF({ ...f, login_id: e.target.value.toLowerCase().trim() })} /></Field>);
        break;
      case "pin":
      case "pin2":
        title = card === "pin" ? "Choose a secret PIN" : "Type it once more";
        lead = card === "pin" ? "Six numbers. Do not tell anyone." : "The same six numbers.";
        body = (
          <PinPad
            key={card}
            compact
            label={title}
            error={error}
            onComplete={(pin) => {
              if (card === "pin") {
                const bad = pinProblems(pin, { loginId: f.login_id })[0];
                if (bad) return setError(bad);
                setF((c) => ({ ...c, pin }));
                go("pin2");
              } else if (pin === f.pin) go("branch");
              else {
                go("pin");
                setError("The two PINs were different. Choose again.");
              }
            }}
          />
        );
        break;
      case "branch":
        title = "Name of the hostel";
        lead = "As everyone calls it.";
        body = form(f.branch_name.trim().length > 1 && /^[A-Z][A-Z0-9]{1,5}$/.test(f.branch_code), () => go("times"), (
          <>
            <Input aria-label="Hostel name" autoFocus className="!h-[64px] !text-[18px]" value={f.branch_name} maxLength={120} onChange={(e) => {
              const name = e.target.value;
              // The short code follows the name until someone changes it.
              setF((c) => ({ ...c, branch_name: name, branch_code: c.branch_code === suggestBranchCode(c.branch_name) ? suggestBranchCode(name) : c.branch_code }));
            }} />
            <Field label="Short code" hint="2 to 6 letters. It shows next to the name." htmlFor="bc"><Input id="bc" className="!w-[140px]" value={f.branch_code} onChange={(e) => setF({ ...f, branch_code: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6) })} /></Field>
          </>
        ));
        break;
      case "times":
        title = "Are these times right?";
        lead = "Change them if not. You can also change them later in Settings.";
        body = form(f.collection_end > f.collection_start, () => void run(() => apiPost("/api/setup", f), (e) => {
          if (e instanceof ApiError && e.code === "WEAK_PIN") setCard("pin");
        }), (
          <div className="space-y-4">
            <Field label="Last time parcels go to the parcel room" htmlFor="tc"><TimeSelect id="tc" value={f.transfer_cutoff} onChange={(v) => setF({ ...f, transfer_cutoff: v })} /></Field>
            <Field label="Students collect from" htmlFor="c1"><TimeSelect id="c1" value={f.collection_start} onChange={(v) => setF({ ...f, collection_start: v })} /></Field>
            <Field label="until" htmlFor="c2"><TimeSelect id="c2" value={f.collection_end} onChange={(v) => setF({ ...f, collection_end: v })} /></Field>
          </div>
        ), "Yes, finish");
        break;
      case "ready":
        title = "It is ready";
        lead = "Sign in with your Staff ID and PIN. Practise first: add a few people, some clothes and a parcel.";
        body = (
          <>
            <ContinueButton href="/sign-in">Open Hostel Loop</ContinueButton>
            {s.lan?.length ? <div><p className="mb-2 flex items-center gap-2 text-[14px]"><Wifi className="h-4 w-4 text-brand" /> Other phones on the same Wi-Fi open</p><CopyLine value={s.lan[0]} /></div> : null}
            {s.storage ? <Quiet onClick={() => window.open(s.storage?.folderUrl, "_blank", "noopener,noreferrer")}><FolderOpen className="mr-1 h-4 w-4" /> See my files in Drive</Quiet> : null}
            <p className="rounded-[14px] bg-brand-soft px-4 py-3 text-[14px] leading-[1.5]">Finished practising? Open <b className="font-medium">Settings → Go live</b>. The real work then starts with empty records.</p>
          </>
        );
        break;
    }
  }

  // ------------------------------------------------------------------ the page
  const back = backTo();
  const phone = view.w > 0 && view.w < 640;
  const short = !phone && view.h < 800; // laptops: the name makes room so the button stays in view
  const word = short ? 40 : phone ? Math.round(view.w * 0.115) : Math.round(Math.min(Math.max(view.w * 0.085, 56), 128));
  const top = short ? 10 : phone ? 28 : 34;
  const high = view.h * 0.52; // where the calm water ends up; it starts lower and rises
  const face = `${started ? card : "start"}-${s ? 1 : 0}`;

  return (
    <div id="main-content" className="relative flex min-h-dvh flex-col items-center overflow-x-hidden bg-background px-4 pb-6 safe-t">
      <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
        {phone ? <BlobCurtain level={arrived ? "rest" : "above"} between={{ top: top + word * 1.12, bottom: top + word * 1.12 + 110 }} className="absolute inset-0 h-full w-full" /> : view.h ? (
          <motion.div className="absolute inset-0" initial={false} animate={{ y: view.h * 0.38 * (1 - progress) }} transition={{ duration: 1.6, ease: [0.65, 0, 0.35, 1] }}>
            <BlobOcean surface={high} height={view.h} risen={arrived} />
            <div className="absolute inset-x-0 top-full h-full bg-[#0400ff]" />
          </motion.div>
        ) : null}
      </div>

      <h1 className="sr-only">Set up Hostel Loop</h1>
      <div className="relative z-10 w-full font-display" style={{ height: word * 1.12, marginTop: top }} aria-hidden="true">
        {arrived && view.w ? <TechText key={`${phone}${short}`} text="HOSTEL LOOP" color={phone ? "#ffffff" : "var(--foreground)"} fontSize={word} fontWeight={400} intro="assemble" introDuration={1.1} labels={false} specks={6} guides={false} selection={false} draggable={false} align="center" className="font-display" /> : null}
      </div>

      <div className={cn("relative z-20 w-full max-w-[500px]", phone ? "mt-[84px]" : short ? "mt-2" : "mt-6")}>
        {/* The cards still to come wait behind this one. */}
        {started && step !== "test" ? <span className="absolute inset-x-5 -bottom-2.5 h-16 rounded-[22px] border border-border bg-card/80" aria-hidden="true" /> : null}
        {arrived ? (
          <AnimatePresence mode="wait" initial>
            <motion.section
              key={face}
              initial={{ opacity: 0, y: 44, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -28, scale: 0.98, transition: { duration: 0.2 } }}
              transition={{ duration: 0.55, ease: EASE }}
              className="signin-card relative rounded-[22px] border border-border bg-card px-6 pb-6 pt-5 sm:px-8 sm:pb-8 [@media(max-height:800px)]:!pb-4 [@media(max-height:800px)]:!pt-3"
              aria-live="polite"
            >
              {started ? (
                <div className="mb-5 [@media(max-height:800px)]:mb-3">
                  <div className="mb-3 flex [@media(max-height:800px)]:mb-1.5 min-h-[44px] items-center justify-between">
                    {back ? <Quiet back onClick={back}>Back</Quiet> : <span />}
                    <span className="t-meta">Step {STEP_NO[step]} of 5</span>
                  </div>
                  <StepBars step={STEP_NO[step]} part={(at + 1) / cards.length} />
                </div>
              ) : null}
              <BlurText key={title} as="h2" text={title} trigger="load" animateBy="words" delay={60} stepDuration={0.4} blur={8} distance={10} className="font-display text-[30px] uppercase leading-[1.08] sm:text-[36px]" />
              {lead ? <p className="mt-2.5 text-[15px] leading-[1.5] text-muted-foreground">{lead}</p> : null}
              {error && card !== "pin" && card !== "pin2" ? <p role="alert" className="mt-4 rounded-[14px] bg-danger-soft px-4 py-3 text-[14.5px] leading-[1.45] text-destructive">{error}</p> : null}
              <div className="mt-5 space-y-5 [@media(max-height:800px)]:mt-3 [@media(max-height:800px)]:space-y-3">{body}</div>
            </motion.section>
          </AnimatePresence>
        ) : null}
      </div>
    </div>
  );
}
