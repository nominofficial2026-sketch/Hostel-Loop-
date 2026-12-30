"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowRight, ArrowUpRight, Check, Copy, FolderOpen, Loader2, Wifi } from "lucide-react";
import { LogoWithName } from "@/components/brand/Logo";
import BlurText from "@/components/reactbits/BlurText";
import { Alert, Button, Field, Input, TimeSelect } from "@/components/ui/primitives";
import { ContinueButton } from "@/components/ui/ContinueButton";
import { apiGet, apiPost } from "@/lib/client/api";
import { cn } from "@/lib/utils";

type Step = "keys" | "connect" | "storage" | "admin" | "test" | "live";
interface Status {
  mode: "setup" | "testing" | "live";
  step: Step;
  access: boolean;
  adminExists: boolean;
  redirectUri?: string;
  google?: { clientId: string; email: string | null; connected: boolean } | null;
  storage?: { folderUrl: string; mainUrl: string; branchUrl: string } | null;
  lan?: string[];
}

const STEPS: Array<{ id: Step; title: string; sub: string }> = [
  { id: "keys", title: "Google key", sub: "Let the app ask Google for access" },
  { id: "connect", title: "Sign in with Google", sub: "The hostel's own Google account" },
  { id: "storage", title: "Create spreadsheets", sub: "One click — the app makes them" },
  { id: "admin", title: "First administrator", sub: "You, for all of Gurukul" },
  { id: "test", title: "Try it", sub: "With friends on the same Wi-Fi" },
];

function CopyLine({ value }: { value: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="flex items-center gap-2 rounded-[12px] border border-border bg-background/70 py-1.5 pl-3 pr-1.5">
      <code className="t-meta min-w-0 flex-1 truncate !text-foreground">{value}</code>
      <button
        type="button"
        onClick={() => {
          void navigator.clipboard.writeText(value).then(() => {
            setDone(true);
            setTimeout(() => setDone(false), 1600);
          });
        }}
        className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-secondary px-3 text-[12.5px] font-medium transition-colors hover:bg-foreground hover:text-background"
      >
        {done ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />} {done ? "Copied" : "Copy"}
      </button>
    </div>
  );
}

function OpenLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="group inline-flex h-10 items-center gap-2 rounded-full bg-primary px-4 text-[13.5px] font-medium text-primary-foreground transition-transform active:scale-[0.98]">
      {children} <ArrowUpRight className="h-4 w-4 transition-transform duration-300 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
    </a>
  );
}

function Task({ n, title, children }: { n: number; title: string; children?: React.ReactNode }) {
  return (
    <li className="relative flex gap-4 pb-6 last:pb-0">
      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full border border-border-strong text-[12.5px] font-medium">{n}</span>
      <div className="min-w-0 flex-1 pt-0.5">
        <p className="text-[15px] leading-[1.45]">{title}</p>
        {children ? <div className="mt-3 flex flex-wrap items-center gap-2">{children}</div> : null}
      </div>
    </li>
  );
}

export function Setup() {
  const [s, setS] = useState<Status | null>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [keys, setKeys] = useState({ client_id: "", client_secret: "" });
  const [creating, setCreating] = useState(0);
  const [f, setF] = useState({ display_name: "", login_id: "", pin: "", pin2: "", branch_name: "", branch_code: "", timezone: "Asia/Kolkata", transfer_cutoff: "17:30", collection_start: "18:00", collection_end: "20:00" });

  const load = useCallback(async () => {
    try {
      const next = await apiGet<Status>("/api/setup");
      if (next.mode === "live" || (next.adminExists && !next.access)) {
        window.location.replace("/sign-in");
        return;
      }
      setS(next);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const g = q.get("google");
    if (g === "connected") setNote("Google is connected.");
    else if (g) setError(g);
    if (q.get("link") === "expired") setError("That setup link has expired. Restart the server to print a new one.");
    if (q.toString()) window.history.replaceState(null, "", "/setup");
    void load();
  }, [load]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError("");
    setNote("");
    try {
      await fn();
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const current = s?.step ?? "keys";
  const index = STEPS.findIndex((x) => x.id === current);

  return (
    <div className="min-h-dvh bg-background">
      <header className="flex items-center justify-between px-5 py-5 sm:px-8">
        <LogoWithName />
        <span className="t-cap">{s?.mode === "testing" ? "Testing" : "Set up"}</span>
      </header>

      <main className="mx-auto grid max-w-[1180px] gap-10 px-5 pb-16 pt-4 sm:px-8 lg:grid-cols-[300px_minmax(0,1fr)] lg:gap-16 lg:pt-10">
        {/* Steps rail */}
        <aside>
          <BlurText as="h1" text="Set up Hostel Loop" trigger="load" animateBy="words" delay={80} stepDuration={0.45} blur={8} distance={12} className="font-display text-[clamp(2.4rem,1.8rem+2vw,3.6rem)] uppercase leading-[0.95]" />
          <p className="mt-4 max-w-[34ch] text-[14px] leading-[1.5] text-muted-foreground">Five short steps. Your records stay in the hostel&apos;s own Google account.</p>
          <ol className="mt-8 space-y-1">
            {STEPS.map((x, i) => {
              const done = i < index || current === "live";
              const active = x.id === current;
              return (
                <li key={x.id} className={cn("flex items-center gap-3 rounded-[12px] px-3 py-2.5 transition-colors", active && "bg-card")}>
                  <span className={cn("grid h-7 w-7 shrink-0 place-items-center rounded-full text-[12px] transition-colors", done ? "bg-foreground text-background" : active ? "bg-brand text-brand-foreground" : "border border-border-strong text-muted-foreground")}>
                    {done ? <Check className="h-3.5 w-3.5" strokeWidth={2.5} /> : i + 1}
                  </span>
                  <span className="min-w-0">
                    <span className={cn("block text-[14px]", !active && !done && "text-muted-foreground")}>{x.title}</span>
                    <span className="block truncate text-[12px] text-muted-foreground">{x.sub}</span>
                  </span>
                </li>
              );
            })}
          </ol>
        </aside>

        {/* Current step */}
        <section className="min-w-0">
          {error ? <Alert tone="danger" className="mb-5">{error}</Alert> : null}
          {note ? <Alert tone="ok" className="mb-5">{note}</Alert> : null}

          {!s ? (
            <div className="grid h-60 place-items-center text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin" /></div>
          ) : !s.access ? (
            <div className="hl-fade-up rounded-[18px] border border-border bg-card p-7 sm:p-9">
              <h2 className="font-display text-[30px] uppercase leading-none">Open the setup link</h2>
              <p className="mt-4 max-w-[52ch] text-[15px] leading-[1.55] text-muted-foreground">
                For safety, setup can only be started by someone at the computer running Hostel Loop. Look at the window where the server is running — it shows a link that begins with <span className="t-meta !text-foreground">http://localhost</span>. Open that link on this computer.
              </p>
            </div>
          ) : (
            <div key={current} className="hl-fade-up rounded-[18px] border border-border bg-card p-6 sm:p-9">
              {current === "keys" ? (
                <>
                  <p className="t-cap">Step 1 of 5</p>
                  <h2 className="mt-2 font-display text-[34px] uppercase leading-none">Make a Google key</h2>
                  <p className="mt-4 max-w-[60ch] text-[15px] leading-[1.55] text-muted-foreground">Hostel Loop saves everything in Google Sheets in the hostel&apos;s own Google account. This key lets the app ask that account for permission. Sign in to Google Cloud with the hostel account, then follow these in order.</p>
                  <ol className="mt-7">
                    <Task n={1} title="Create a project and name it “Hostel Loop”.">
                      <OpenLink href="https://console.cloud.google.com/projectcreate">Open Google Cloud</OpenLink>
                    </Task>
                    <Task n={2} title="Turn on Google Drive and Google Sheets for that project (press “Enable” on each).">
                      <OpenLink href="https://console.cloud.google.com/apis/library/drive.googleapis.com">Turn on Drive</OpenLink>
                      <OpenLink href="https://console.cloud.google.com/apis/library/sheets.googleapis.com">Turn on Sheets</OpenLink>
                    </Task>
                    <Task n={3} title="Set up the sign-in screen: app name “Hostel Loop”, your email. If the hostel uses Google Workspace choose “Internal”; otherwise choose “External” and then press “Publish app” — if you leave it in testing, Google stops access after 7 days.">
                      <OpenLink href="https://console.cloud.google.com/auth/overview">Open sign-in screen</OpenLink>
                    </Task>
                    <Task n={4} title="Create the key: choose “Web application”, and under “Authorised redirect URIs” paste this address exactly:">
                      <div className="w-full">{s.redirectUri ? <CopyLine value={s.redirectUri} /> : null}</div>
                      <OpenLink href="https://console.cloud.google.com/auth/clients/create">Create the key</OpenLink>
                    </Task>
                    <Task n={5} title="Google now shows a Client ID and a Client secret. Copy both here." />
                  </ol>
                  <form
                    className="mt-2 grid gap-4 sm:grid-cols-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void run(() => apiPost("/api/setup/google-app", keys).then(() => undefined));
                    }}
                  >
                    <Field label="Client ID" htmlFor="cid"><Input id="cid" value={keys.client_id} onChange={(e) => setKeys({ ...keys, client_id: e.target.value })} placeholder="…apps.googleusercontent.com" autoComplete="off" spellCheck={false} required /></Field>
                    <Field label="Client secret" htmlFor="csec"><Input id="csec" type="password" value={keys.client_secret} onChange={(e) => setKeys({ ...keys, client_secret: e.target.value })} autoComplete="off" required /></Field>
                    <Button type="submit" size="xl" className="sm:col-span-2" loading={busy}>Save the key <ArrowRight className="h-5 w-5" /></Button>
                  </form>
                </>
              ) : current === "connect" ? (
                <>
                  <p className="t-cap">Step 2 of 5</p>
                  <h2 className="mt-2 font-display text-[34px] uppercase leading-none">Sign in with Google</h2>
                  <p className="mt-4 max-w-[60ch] text-[15px] leading-[1.55] text-muted-foreground">Use the hostel&apos;s own Google account — for example a hostel office account — not a personal one, so records stay with Gurukul if people change. Hostel Loop can only see the files it creates itself.</p>
                  <p className="mt-3 max-w-[60ch] text-[13.5px] leading-[1.5] text-muted-foreground">Do this step on the computer running Hostel Loop (Google only allows it from there or from the final web address).</p>
                  <ContinueButton href="/api/setup/google/start" className="mt-7 sm:w-[420px]" leading={<svg viewBox="0 0 48 48" className="h-8 w-8" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>}>Sign in with Google</ContinueButton>
                </>
              ) : current === "storage" ? (
                <>
                  <p className="t-cap">Step 3 of 5</p>
                  <h2 className="mt-2 font-display text-[34px] uppercase leading-none">Create the spreadsheets</h2>
                  <p className="mt-4 max-w-[60ch] text-[15px] leading-[1.55] text-muted-foreground">Connected as <span className="text-foreground">{s.google?.email || "your Google account"}</span>. One click makes a “Hostel Loop” folder in that account&apos;s Drive with everything inside. Nothing is shared with anyone.</p>
                  <ul className="mt-6 space-y-2.5">
                    {["A “Hostel Loop” folder", "A private folder for parcel photos", "A folder for yearly archives", "Main records spreadsheet", "Sign-in keys spreadsheet", "Branch records spreadsheet"].map((label, i) => (
                      <li key={label} className="flex items-center gap-3 text-[14.5px]">
                        <span className={cn("grid h-6 w-6 place-items-center rounded-full transition-colors duration-300", creating > i ? "bg-brand text-brand-foreground" : "border border-border-strong")}>
                          {creating > i ? <Check className="h-3.5 w-3.5" strokeWidth={2.5} /> : busy && creating === i ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                        </span>
                        <span className={cn(creating > i ? "text-foreground" : "text-muted-foreground")}>{label}</span>
                      </li>
                    ))}
                  </ul>
                  <Button
                    size="xl"
                    className="mt-8 w-full sm:w-[420px]"
                    loading={busy}
                    onClick={() =>
                      void run(async () => {
                        setCreating(0);
                        const tick = setInterval(() => setCreating((c) => Math.min(c + 1, 5)), 700);
                        try {
                          await apiPost("/api/setup/storage", {});
                          setCreating(6);
                        } finally {
                          clearInterval(tick);
                        }
                      })
                    }
                  >
                    Create my spreadsheets <ArrowRight className="h-5 w-5" />
                  </Button>
                </>
              ) : current === "admin" ? (
                <>
                  <p className="t-cap">Step 4 of 5</p>
                  <h2 className="mt-2 font-display text-[34px] uppercase leading-none">First administrator</h2>
                  <p className="mt-4 max-w-[60ch] text-[15px] leading-[1.55] text-muted-foreground">This account looks after all of Gurukul: branches, staff and settings. You&apos;ll add everyone else from inside the app.</p>
                  {s.storage ? <a href={s.storage.folderUrl} target="_blank" rel="noreferrer" className="mt-4 inline-flex items-center gap-2 text-[13.5px] text-brand hover:underline"><FolderOpen className="h-4 w-4" /> Open the Hostel Loop folder in Drive</a> : null}
                  <form
                    className="mt-7 grid gap-4 sm:grid-cols-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (f.pin !== f.pin2) {
                        setError("The two PINs don't match.");
                        return;
                      }
                      void run(() => apiPost("/api/setup", { ...f, pin2: undefined }).then(() => undefined));
                    }}
                  >
                    <Field label="Your full name" htmlFor="dn"><Input id="dn" value={f.display_name} onChange={(e) => setF({ ...f, display_name: e.target.value })} required /></Field>
                    <Field label="Your Staff ID" hint="Letters, numbers and dots — for example priya.s" htmlFor="li"><Input id="li" value={f.login_id} onChange={(e) => setF({ ...f, login_id: e.target.value.toLowerCase() })} autoCapitalize="none" spellCheck={false} required /></Field>
                    <Field label="Choose a 6-digit PIN" hint="Not 123456, not one digit repeated, not a year." htmlFor="p1"><Input id="p1" type="password" inputMode="numeric" maxLength={6} autoComplete="new-password" value={f.pin} onChange={(e) => setF({ ...f, pin: e.target.value.replace(/\D/g, "").slice(0, 6) })} required /></Field>
                    <Field label="Type the PIN again" htmlFor="p2"><Input id="p2" type="password" inputMode="numeric" maxLength={6} autoComplete="new-password" value={f.pin2} onChange={(e) => setF({ ...f, pin2: e.target.value.replace(/\D/g, "").slice(0, 6) })} required /></Field>
                    <Field label="First branch name" hint="As staff call it" htmlFor="bn"><Input id="bn" value={f.branch_name} onChange={(e) => setF({ ...f, branch_name: e.target.value })} required /></Field>
                    <Field label="Short code for the branch" hint="2–6 letters, for example BLR" htmlFor="bc"><Input id="bc" value={f.branch_code} onChange={(e) => setF({ ...f, branch_code: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6) })} required /></Field>
                    <div className="sm:col-span-2"><Field label="Last time to send parcels to the parcel room" htmlFor="tc"><TimeSelect id="tc" value={f.transfer_cutoff} onChange={(v) => setF({ ...f, transfer_cutoff: v })} /></Field></div>
                    <Field label="Students can collect from" htmlFor="cs"><TimeSelect id="cs" value={f.collection_start} onChange={(v) => setF({ ...f, collection_start: v })} /></Field>
                    <Field label="until" htmlFor="ce"><TimeSelect id="ce" value={f.collection_end} onChange={(v) => setF({ ...f, collection_end: v })} /></Field>
                    <Button type="submit" size="xl" className="sm:col-span-2" loading={busy}>Create my account <ArrowRight className="h-5 w-5" /></Button>
                  </form>
                </>
              ) : (
                <>
                  <p className="t-cap">Step 5 of 5</p>
                  <h2 className="mt-2 font-display text-[34px] uppercase leading-none">Ready to try</h2>
                  <p className="mt-4 max-w-[60ch] text-[15px] leading-[1.55] text-muted-foreground">Everything saves into your Google Sheets right away. Add a few staff, record some laundry and parcels, and check the spreadsheets fill up.</p>
                  {s.lan?.length ? (
                    <div className="mt-6 rounded-[14px] border border-border p-5">
                      <p className="flex items-center gap-2 text-[14.5px]"><Wifi className="h-4 w-4 text-brand" /> Friends on the same Wi-Fi can open:</p>
                      <div className="mt-3 space-y-2">{s.lan.map((u) => <CopyLine key={u} value={u} />)}</div>
                    </div>
                  ) : null}
                  {s.storage ? (
                    <div className="mt-5 flex flex-wrap gap-2">
                      <OpenLink href={s.storage.folderUrl}>Hostel Loop folder</OpenLink>
                      <OpenLink href={s.storage.mainUrl}>Main records</OpenLink>
                      <OpenLink href={s.storage.branchUrl}>Branch records</OpenLink>
                    </div>
                  ) : null}
                  <div className="mt-7 rounded-[14px] bg-brand-soft p-5 text-[14.5px] leading-[1.55]">
                    <p className="font-medium text-brand">When testing is done</p>
                    <p className="mt-1 text-foreground">Sign in, open <span className="font-medium">Settings → Go live</span> and press the button. Every branch starts with fresh, empty records; staff added while testing are paused (you can switch them back on); this setup page closes for good.</p>
                  </div>
                  <ContinueButton href="/sign-in" className="mt-7 sm:w-[420px]">Open sign-in</ContinueButton>
                </>
              )}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
