"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { MotionConfig } from "motion/react";
import type { Me } from "@/lib/server/me";
import { translate, type Lang } from "@/lib/shared/i18n";
import type { Permission } from "@/lib/shared/permissions";
import { toastManager } from "@/components/ui/toast";
import { applyLook, forgetLook } from "@/lib/client/look";
import type { Look } from "@/lib/shared/look";
import { apiGet, apiPost, runOp } from "@/lib/client/api";
import { initOffline, lockAndWipe, outboxCounts, subscribe, syncNow, type OutboxStatus } from "@/lib/client/offline";

interface SessionValue {
  me: Me;
  lang: Lang;
  t: (key: string) => string;
  can: (...any: Permission[]) => boolean;
  setLanguage: (lang: Lang) => Promise<void>;
  signOut: (reason?: "idle" | "manual" | "expired") => Promise<void>;
  online: boolean;
  outbox: Record<OutboxStatus, number>;
  refreshMe: () => Promise<void>;
  locked: boolean;
  unlock: (pin: string) => Promise<void>;
  look: Look;
  /** Changes the person's own look at once and saves it to their record. */
  setLook: (change: Partial<Look>) => void;
}

const Ctx = createContext<SessionValue | null>(null);
const EMPTY: Record<OutboxStatus, number> = { saved_locally: 0, pending: 0, syncing: 0, confirmed: 0, conflict: 0, failed: 0 };
/** Confirmed: quick lock after 2 minutes idle; full sign-out and wipe after 20 minutes. */
const LOCK_AFTER_MS = 2 * 60 * 1000;
const HEARTBEAT_MS = 40_000;

export function SessionProvider({ initial, initiallyLocked = false, children }: { initial: Me; initiallyLocked?: boolean; children: ReactNode }) {
  const router = useRouter();
  const [me, setMe] = useState<Me>(initial);
  const [lang, setLang] = useState<Lang>((initial.language || "en") as Lang);
  const [online, setOnline] = useState(true);
  const [outbox, setOutbox] = useState(EMPTY);
  const [locked, setLocked] = useState(initiallyLocked);
  const [look, setLookState] = useState<Look>(initial.look);
  const latestLook = useRef<Look>(initial.look); // two quick taps must both count
  const savedLook = useRef<Look>(initial.look);
  const lookTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastActivity = useRef(0);
  const lastBeat = useRef(0);
  const lockedRef = useRef(initiallyLocked);
  const signingOut = useRef(false);

  const signOut = useCallback(async (reason: "idle" | "manual" | "expired" = "manual") => {
    if (signingOut.current) return;
    signingOut.current = true;
    forgetLook();
    await lockAndWipe();
    await apiPost("/api/auth/logout", {}).catch(() => undefined);
    const mobile = window.location.pathname.startsWith("/m/") ? "/m" : "";
    window.location.replace(`${mobile}/sign-in${reason !== "manual" ? `?reason=${reason}` : ""}`);
  }, []);

  const lock = useCallback(() => {
    lockedRef.current = true;
    setLocked(true);
  }, []);

  const unlock = useCallback(async (pin: string) => {
    await apiPost("/api/auth/unlock", { pin });
    lockedRef.current = false;
    lastActivity.current = Date.now();
    lastBeat.current = Date.now();
    setLocked(false);
    router.refresh();
  }, [router]);

  // The look comes from the staff record; "auto" also follows the device when it turns dark.
  useEffect(() => {
    applyLook(look);
    if (look.mode !== "auto") return;
    const dark = window.matchMedia("(prefers-color-scheme: dark)");
    const follow = () => applyLook(look);
    dark.addEventListener("change", follow);
    return () => dark.removeEventListener("change", follow);
  }, [look]);

  const setLook = useCallback((change: Partial<Look>) => {
    const next = { ...latestLook.current, ...change };
    latestLook.current = next;
    setLookState(next);
    // Trying several themes in a row saves only the last one.
    if (lookTimer.current) clearTimeout(lookTimer.current);
    lookTimer.current = setTimeout(() => {
      runOp("staff.appearance", next).then(
        () => { savedLook.current = next; },
        (e: Error) => {
          latestLook.current = savedLook.current;
          setLookState(savedLook.current);
          toastManager.add({ title: e.message, type: "error" });
        },
      );
    }, 700);
  }, []);

  // Offline key + sync engine
  useEffect(() => {
    void initOffline(me.staffId, me.deviceKey).then(() => syncNow());
    const refresh = () => void outboxCounts().then(setOutbox);
    refresh();
    const unsub = subscribe(refresh);
    const tick = setInterval(() => {
      if (!lockedRef.current) void syncNow();
    }, 20_000);
    return () => {
      unsub();
      clearInterval(tick);
    };
  }, [me.staffId, me.deviceKey]);

  useEffect(() => {
    const update = () => {
      setOnline(navigator.onLine);
      if (navigator.onLine && !lockedRef.current) void syncNow();
    };
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  // Activity → heartbeat (server-enforced lock), idle → quick lock → full sign-out.
  useEffect(() => {
    (window as unknown as { __HL_TZ?: string }).__HL_TZ = me.branch.timeZone;
    lastActivity.current = Date.now();
    lastBeat.current = Date.now();
    const bump = () => {
      if (lockedRef.current) return;
      lastActivity.current = Date.now();
      if (Date.now() - lastBeat.current > HEARTBEAT_MS && navigator.onLine) {
        lastBeat.current = Date.now();
        void apiPost("/api/auth/heartbeat", {}).catch(() => undefined);
      }
    };
    const events = ["pointerdown", "keydown", "touchstart", "wheel"] as const;
    events.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    const timer = setInterval(() => {
      if (me.trustedDevice) return; // stays signed in until the person signs out
      const idle = Date.now() - lastActivity.current;
      if (idle > me.inactivityMinutes * 60_000) void signOut("idle");
      else if (idle > LOCK_AFTER_MS && !lockedRef.current) lock();
    }, 5_000);
    const onLocked = () => lock();
    const onUnauthorized = () => void signOut("expired");
    window.addEventListener("hl:locked", onLocked);
    window.addEventListener("hl:unauthorized", onUnauthorized);
    return () => {
      events.forEach((e) => window.removeEventListener(e, bump));
      clearInterval(timer);
      window.removeEventListener("hl:locked", onLocked);
      window.removeEventListener("hl:unauthorized", onUnauthorized);
    };
  }, [me.inactivityMinutes, me.trustedDevice, me.branch.timeZone, signOut, lock]);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const refreshMe = useCallback(async () => {
    const next = await apiGet<Me>("/api/auth/me");
    setMe(next);
    router.refresh();
  }, [router]);

  const setLanguage = useCallback(async (next: Lang) => {
    setLang(next);
    try {
      localStorage.setItem("hl_lang", next);
    } catch {
      /* ignore */
    }
    await runOp("staff.language", { language: next }).catch(() => undefined);
    setMe((m) => ({ ...m, language: next }));
  }, []);

  const value = useMemo<SessionValue>(() => {
    const perms = new Set(me.permissions);
    return { me, lang, t: (key) => translate(lang, key), can: (...any) => any.some((p) => perms.has(p)), setLanguage, signOut, online, outbox, refreshMe, locked, unlock, look, setLook };
  }, [me, lang, setLanguage, signOut, online, outbox, refreshMe, locked, unlock, look, setLook]);

  return (
    <Ctx.Provider value={value}>
      <MotionConfig reducedMotion={look.motion === "calm" ? "always" : "user"}>{children}</MotionConfig>
    </Ctx.Provider>
  );
}

export function useSession(): SessionValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useSession must be used inside SessionProvider");
  return v;
}
