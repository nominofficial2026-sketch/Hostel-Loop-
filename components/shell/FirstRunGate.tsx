"use client";

import { useState, type ReactNode } from "react";
import { LogOut } from "lucide-react";
import { useSession } from "@/components/providers/SessionProvider";
import { LanguageCards } from "@/components/ui/LanguagePicker";
import type { Lang } from "@/lib/shared/i18n";
import { ApiError, runOp } from "@/lib/client/api";
import { Logo } from "@/components/brand/Logo";
import { PinPad } from "@/components/features/sign-in/PinPad";
import { Clock } from "./Clock";
import { cn } from "@/lib/utils";

function Frame({ children, footer }: { children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="fixed inset-0 z-[80] flex flex-col overflow-y-auto bg-background safe-t safe-b">
      <div className="relative mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center px-6 py-8">{children}</div>
      {footer ? <div className="relative mx-auto w-full max-w-md px-6 pb-8">{footer}</div> : null}
    </div>
  );
}

/** Three steps: PIN you were given → new PIN → confirm. Strict PIN rules are checked by the server. */
export function SetPinFlow({ onDone, given }: { onDone: () => void; given?: boolean }) {
  const { t } = useSession();
  const [stage, setStage] = useState<"current" | "new" | "confirm">("current");
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [resetKey, setResetKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const fail = (msg: string, back: "current" | "new") => {
    setError(msg);
    setStage(back);
    setResetKey((k) => k + 1);
  };
  return (
    <div className="flex w-full flex-col items-center">
      <div className="mb-8 flex gap-1.5" aria-hidden="true">
        {(["current", "new", "confirm"] as const).map((s) => (
          <span key={s} className={cn("h-1 w-8 rounded-full transition-colors", s === stage || (stage === "confirm" && s !== "confirm") || (stage === "new" && s === "current") ? "bg-foreground" : "bg-border-strong")} />
        ))}
      </div>
      <PinPad
        resetKey={resetKey}
        error={error}
        busy={busy}
        label={stage === "current" ? (given ? t("pin.current") : t("lock.resume")) : stage === "new" ? t("pin.new") : t("pin.confirm")}
        onComplete={async (pin) => {
          setError(undefined);
          if (stage === "current") {
            setCurrent(pin);
            setStage("new");
            setResetKey((k) => k + 1);
            return;
          }
          if (stage === "new") {
            setNext(pin);
            setStage("confirm");
            setResetKey((k) => k + 1);
            return;
          }
          if (pin !== next) return fail(t("pin.mismatch"), "new");
          setBusy(true);
          try {
            await runOp("staff.changePin", { current_pin: current, new_pin: next });
            onDone();
          } catch (e) {
            const err = e as ApiError;
            fail(err.message, err.code === "WRONG_PIN" ? "current" : "new");
          } finally {
            setBusy(false);
          }
        }}
      />
      {stage !== "current" ? <p className="mt-6 max-w-xs text-center text-[13px] leading-relaxed text-faint">{t("pin.setHelp")}</p> : null}
    </div>
  );
}

/** Quick lock (2 minutes idle): same person resumes with their PIN, or another person switches. */
function LockScreen() {
  const { me, t, unlock, signOut } = useSession();
  const [error, setError] = useState<string | undefined>();
  const [resetKey, setResetKey] = useState(0);
  const [busy, setBusy] = useState(false);
  return (
    <Frame
      footer={
        <button type="button" onClick={() => void signOut("manual")} className="flex h-12 w-full items-center justify-center gap-2 rounded-full border border-border text-[12px] uppercase tracking-[0.04em] text-muted-foreground hover:bg-card hover:text-foreground">
          <LogOut className="h-4 w-4" aria-hidden="true" /> {t("lock.switchUser")}
        </button>
      }
    >
      <Clock size="md" />
      <div className="mb-8 mt-10 flex items-center gap-3 self-stretch rounded-[16px] border border-border bg-card px-4 py-3">
        <Logo size={32} />
        <div className="min-w-0">
          <p className="truncate text-[14px] uppercase tracking-[0.03em]">{me.name}</p>
          <p className="t-cap truncate">
            {t("lock.locked")} · {me.branch.code}
          </p>
        </div>
      </div>
      <PinPad
        compact
        label={t("lock.resume")}
        error={error}
        resetKey={resetKey}
        busy={busy}
        onComplete={async (pin) => {
          setBusy(true);
          setError(undefined);
          try {
            await unlock(pin);
          } catch (e) {
            setError((e as ApiError).message);
            setResetKey((k) => k + 1);
            if ((e as ApiError).code === "ACCOUNT_LOCKED") setTimeout(() => void signOut("manual"), 2500);
          } finally {
            setBusy(false);
          }
        }}
      />
    </Frame>
  );
}

export function FirstRunGate({ children }: { children: ReactNode }) {
  const { me, lang, setLanguage, refreshMe, signOut, locked, t } = useSession();
  const [busy, setBusy] = useState<Lang | null>(null);

  if (locked) return <LockScreen />;

  if (me.mustChangePassword) {
    return (
      <Frame footer={<button type="button" onClick={() => void signOut("manual")} className="h-12 w-full rounded-full text-[15px] font-medium text-muted-foreground hover:bg-muted">{t("header.signOut")}</button>}>
        <Logo size={44} />
        <h1 className="t-title mt-6 text-center">{t("pin.setTitle")}</h1>
        <p className="mb-8 mt-2 text-center text-[14px] text-muted-foreground">{me.name}</p>
        <SetPinFlow given onDone={() => void refreshMe()} />
      </Frame>
    );
  }

  if (!me.language) {
    return (
      <Frame>
        <Logo size={44} />
        <h1 className="t-title mt-6 text-center">Choose your language</h1>
        <p className="mt-2 text-center text-[15px] text-muted-foreground">ನಿಮ್ಮ ಭಾಷೆಯನ್ನು ಆರಿಸಿ · अपनी भाषा चुनें</p>
        <div className="mt-10 w-full">
          <LanguageCards
            value={lang}
            busy={busy}
            label="Choose your language"
            onChange={async (l) => {
              setBusy(l);
              await setLanguage(l);
              setBusy(null);
            }}
          />
        </div>
        <p className="mt-6 text-center text-[13px] text-faint">You can change this later in your account.</p>
      </Frame>
    );
  }

  return <>{children}</>;
}
