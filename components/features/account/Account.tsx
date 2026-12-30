"use client";

import Link from "next/link";
import { useCallback, useState, type MouseEvent, type ReactNode } from "react";
import { Building2, Check, ChevronRight, KeyRound, Languages, LogOut, MonitorSmartphone, Palette, Pencil, ShieldCheck, UserCog, type LucideIcon } from "lucide-react";
import { Avatar } from "@/components/brand/Avatar";
import { Rise } from "@/components/features/home/HomeParts";
import { useSession } from "@/components/providers/SessionProvider";
import { SetPinFlow } from "@/components/shell/FirstRunGate";
import { ConfirmDialog, type Question } from "@/components/ui/ConfirmDialog";
import { LanguagePicker } from "@/components/ui/LanguagePicker";
import { LayerSheet, originOf, type Origin } from "@/components/ui/LayerSheet";
import { Alert, Badge, Button } from "@/components/ui/primitives";
import { runOp } from "@/lib/client/api";
import { formatDate } from "@/lib/client/format";
import { useData } from "@/lib/client/useData";
import { LANG_NAMES } from "@/lib/shared/i18n";
import { PICTURES } from "@/lib/shared/look";
import { PERMISSIONS } from "@/lib/shared/permissions";
import { cn } from "@/lib/utils";
import { Personalise } from "./Personalise";
import { RenameDialog } from "./RenameDialog";

type Device = { device_id: string; label: string; last_seen_at: string; current: boolean };
type Layer = "look" | "picture" | "language" | "pin" | "devices" | "canDo";

const row = "flex min-h-[64px] w-full items-center gap-4 px-5 text-left transition-colors hover:bg-muted active:bg-secondary";

function RowBody({ icon: Icon, label, value }: { icon: LucideIcon; label: string; value?: string }) {
  return (
    <>
      <Icon className="h-5 w-5 shrink-0 text-brand" strokeWidth={1.8} aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block text-[14.5px] font-medium">{label}</span>
        {value ? <span className="block truncate text-[12.5px] text-muted-foreground">{value}</span> : null}
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-faint" aria-hidden="true" />
    </>
  );
}

/** My profile: who you are, how the app looks for you, and the settings that belong to you. */
export function Account() {
  const { me, t, can, lang, setLanguage, look, setLook, signOut } = useSession();
  const [layer, setLayer] = useState<{ kind: Layer; origin: Origin } | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [pinDone, setPinDone] = useState(false);
  const close = useCallback(() => setLayer(null), []);
  const open = (kind: Layer) => (e: MouseEvent<HTMLElement>) => {
    setPinDone(false);
    setLayer({ kind, origin: originOf(e) });
  };

  const content: Record<Layer, { title: string; body: ReactNode }> = {
    look: { title: t("look.title"), body: <Personalise /> },
    picture: {
      title: t("profile.picture"),
      body: (
        <div role="radiogroup" aria-label={t("profile.picture")} className="grid grid-cols-4 gap-4">
          {PICTURES.map((p) => (
            <button key={p} type="button" role="radio" aria-checked={look.picture === p} aria-label={t(`picture.${p}`)} onClick={() => setLook({ picture: p })} className={cn("rounded-full border-[3px] p-1 transition-[border-color,transform] duration-300 active:scale-95", look.picture === p ? "border-brand" : "border-transparent hover:border-border-strong")}>
              <Avatar name={me.name} picture={p} className="aspect-square h-auto w-full text-[clamp(18px,5vw,32px)]" />
            </button>
          ))}
        </div>
      ),
    },
    language: { title: t("header.language"), body: <div className="flex justify-center"><LanguagePicker value={lang} onChange={(l) => void setLanguage(l)} label={t("header.language")} /></div> },
    pin: { title: t("account.changePin"), body: pinDone ? <Alert tone="ok">{t("account.pinChanged")}</Alert> : <><p className="mb-6 text-center text-[14px] text-muted-foreground">{t("account.changePinHint")}</p><SetPinFlow onDone={() => setPinDone(true)} /></> },
    devices: { title: t("account.devices"), body: <TrustedDevices /> },
    canDo: {
      title: t("account.canDo"),
      body: (
        <ul className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
          {me.permissions.map((p) => (
            <li key={p} className="flex gap-2.5 text-[14px] leading-snug">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
              {PERMISSIONS[p as keyof typeof PERMISSIONS] ?? p}
            </li>
          ))}
        </ul>
      ),
    },
  };

  const layerRow = (kind: Layer, icon: LucideIcon, label: string, value?: string, className?: string) => (
    <li className={className}>
      <button type="button" onClick={open(kind)} aria-haspopup="dialog" className={row}><RowBody icon={icon} label={label} value={value} /></button>
    </li>
  );

  return (
    <div className="fill">
      <header className="mb-6 flex flex-wrap items-center gap-x-6 gap-y-4 md:mb-8">
        <button type="button" onClick={open("picture")} aria-label={t("profile.picture")} className="group relative shrink-0 rounded-full transition-transform active:scale-95">
          <Avatar name={me.name} picture={look.picture} className="h-[72px] w-[72px] text-[24px] md:h-[104px] md:w-[104px] md:text-[34px]" />
          <span className="absolute -bottom-0.5 -right-0.5 grid h-8 w-8 place-items-center rounded-full border-2 border-background bg-foreground text-background" aria-hidden="true"><Pencil className="h-3.5 w-3.5" /></span>
        </button>
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-display text-[26px] uppercase leading-[1.1] md:text-[clamp(2.2rem,1.5rem+2vw,3.4rem)]">{me.name}</h1>
          <p className="mt-1 truncate text-[13px] text-muted-foreground md:text-[14.5px]">{me.roleLabel} · {me.branch.name}</p>
          <button type="button" onClick={() => setRenaming(true)} className="mt-1 -ml-2 h-9 rounded-full px-2 text-[14px] font-medium text-brand transition-colors hover:bg-brand-soft">{t("profile.rename")}</button>
        </div>
        <dl className="hidden gap-10 lg:flex">
          <div><dt className="text-[12.5px] text-muted-foreground">{t("signin.loginId")}</dt><dd className="mt-1 text-[15px] font-medium">{me.loginId}</dd></div>
          <div><dt className="text-[12.5px] text-muted-foreground">{t("account.thisDevice")}</dt><dd className="mt-1 text-[15px] font-medium">{t(me.trustedDevice ? "profile.trusted" : "profile.shared")}</dd></div>
        </dl>
      </header>

      <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-12">
        <Rise className="hidden md:block xl:col-span-7">
          <section className="rounded-[28px] border border-border bg-card px-5 pb-2 pt-5 md:px-6 md:pt-6" aria-label={t("look.title")}>
            <h2 className="mb-4 font-display text-[22px] uppercase leading-none md:text-[26px]">{t("look.title")}</h2>
            <Personalise />
          </section>
        </Rise>
        <Rise i={1} className="xl:col-span-5">
          <section className="overflow-hidden rounded-[28px] border border-border bg-card" aria-label={t("profile.settings")}>
            <h2 className="hidden px-5 pb-4 pt-6 font-display text-[26px] uppercase leading-none md:block">{t("profile.settings")}</h2>
            <ul className="divide-y divide-border md:border-t md:border-border">
              {layerRow("look", Palette, t("look.title"), t(`look.${look.look}`), "md:hidden")}
              {layerRow("language", Languages, t("header.language"), LANG_NAMES[lang])}
              {layerRow("pin", KeyRound, t("account.changePin"))}
              {layerRow("devices", MonitorSmartphone, t("account.devices"), t(me.trustedDevice ? "profile.trusted" : "profile.shared"))}
              {layerRow("canDo", ShieldCheck, t("account.canDo"), me.roleLabel)}
              {can("staff.manage", "staff.manage.central") ? <li><Link href="/admin/staff" className={row}><RowBody icon={UserCog} label={t("nav.staff")} /></Link></li> : null}
              {can("settings.branch.manage", "settings.central.manage") ? <li><Link href="/admin/settings" className={row}><RowBody icon={Building2} label={t("nav.settings")} value={me.branch.name} /></Link></li> : null}
            </ul>
          </section>
          <Button size="lg" variant="outline" className="mt-4 h-14 w-full rounded-full" onClick={() => void signOut("manual")}>
            <LogOut className="h-4 w-4" aria-hidden="true" /> {t("header.signOut")}
          </Button>
        </Rise>
      </div>

      <RenameDialog open={renaming} onClose={() => setRenaming(false)} />
      <LayerSheet open={!!layer} origin={layer?.origin ?? null} onBack={close} title={layer ? content[layer.kind].title : undefined}>
        <div className="mx-auto w-full max-w-[640px] px-4 pb-10 pt-4 sm:px-6">{layer ? content[layer.kind].body : null}</div>
      </LayerSheet>
    </div>
  );
}

/** Every device this person ticked "Trust this device" on, so a lost phone can be signed out. */
function TrustedDevices() {
  const { me, t, online } = useSession();
  const devices = useData<Device[]>("/api/data/devices");
  const [question, setQuestion] = useState<Question | null>(null);
  const others = (devices.data ?? []).filter((d) => !d.current);
  const here = (devices.data ?? []).find((d) => d.current);
  return (
    <div>
      <p className="mb-4 text-[14px] text-muted-foreground">{me.trustedDevice ? t("account.trustedHere") : t("account.notTrustedHere")}</p>
      <ul className="space-y-2">
        {[...(here ? [here] : []), ...others].map((d) => (
          <li key={d.device_id} className="flex min-h-[60px] items-center gap-3 rounded-[16px] border border-border bg-card px-4 py-2.5">
            <MonitorSmartphone className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14.5px] font-medium">{d.label}</span>
              <span className="block text-[12.5px] text-muted-foreground">{t("account.lastUsed")} {formatDate(d.last_seen_at)}</span>
            </span>
            {d.current ? (
              <Badge tone="info">{t("account.thisDevice")}</Badge>
            ) : (
              <Button
                size="sm"
                variant="outline"
                disabled={!online}
                onClick={() =>
                  setQuestion({
                    title: d.label,
                    detail: t("account.removeDetail"),
                    action: t("common.remove"),
                    run: () => runOp("device.remove", { device_id: d.device_id }).then(devices.reload),
                  })
                }
              >
                {t("common.remove")}
              </Button>
            )}
          </li>
        ))}
      </ul>
      <ConfirmDialog question={question} onClose={() => setQuestion(null)} />
    </div>
  );
}
