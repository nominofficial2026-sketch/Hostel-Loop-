"use client";

import { useCallback, useState, type MouseEvent, type ReactNode } from "react";
import { Activity, Archive, Building2, CalendarDays, Camera, Check, ChevronRight, Clock, DoorOpen, Handshake, Layers3, Minus, PackageCheck, PackageOpen, Pencil, Plus, Shirt, Truck, Wrench, X, type LucideIcon } from "lucide-react";
import { Rise } from "@/components/features/home/HomeParts";
import { useSession } from "@/components/providers/SessionProvider";
import { LayerSheet, originOf, type Origin } from "@/components/ui/LayerSheet";
import { Button, Input } from "@/components/ui/primitives";
import { toastManager } from "@/components/ui/toast";
import { runOp } from "@/lib/client/api";
import { clock12 } from "@/lib/client/format";
import type { Lang } from "@/lib/shared/i18n";
import type { SettingKey } from "@/lib/shared/validation";
import { cn } from "@/lib/utils";

/**
 * Hostel settings, made for people who rarely use a computer: every line says what is set now.
 * Tapping it asks one question with big answers. Nothing needs typing except a gate or floor name.
 */

export interface SimpleSettingsData {
  values: Record<string, string>;
  floors: Array<{ floor_id: string; label: string; sort_order: number; status: string }>;
  canEdit: boolean;
}

type T = ReturnType<typeof useSession>["t"];
type Save = (values: Partial<Record<SettingKey, string>>) => Promise<void>;

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const LOCALE: Record<Lang, string> = { en: "en-IN", kn: "kn-IN", hi: "hi-IN" };
/** 1 Jan 2024 was a Monday. */
const dayName = (i: number, lang: Lang, weekday: "short" | "long") => new Intl.DateTimeFormat(LOCALE[lang], { weekday, timeZone: "UTC" }).format(Date.UTC(2024, 0, 1 + i));
const chosenDays = (text: string) => DAYS.map((d, i) => (new RegExp(`\\b${d}`, "i").test(text) ? i : -1)).filter((i) => i >= 0);
const names = (text: string) => text.split(",").map((s) => s.trim()).filter(Boolean);
/** Working hours are kept as "06:00-22:00". */
const hoursOf = (text: string): [string, string] | null => {
  const m = /^(\d{2}:\d{2})-(\d{2}:\d{2})$/.exec(text.trim());
  return m ? [m[1], m[2]] : null;
};
const step = (time: string, by: number) => {
  const [h, m] = time.split(":").map(Number);
  const total = (h * 60 + m + by + 1440) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
};

function amount(t: T, days: number): string {
  if (days % 30 === 0) return `${days / 30} ${t(days === 30 ? "set.month" : "set.months")}`;
  return `${days} ${t(days === 1 ? "set.day" : "set.days")}`;
}

// ------------------------------------------------------------------ the big answers

function Choices({ value, options, busy, onPick }: { value: string; options: Array<{ value: string; label: string; hint?: string }>; busy: boolean; onPick: (v: string) => void }) {
  return (
    <div role="radiogroup" className="grid gap-3">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button key={o.value} type="button" role="radio" aria-checked={on} disabled={busy} onClick={() => onPick(o.value)} className={cn("flex min-h-[68px] items-center gap-4 rounded-[20px] border-2 bg-card px-5 text-left transition-[border-color,transform] duration-200 active:scale-[0.985]", on ? "border-brand" : "border-border hover:border-border-strong")}>
            <span className="min-w-0 flex-1">
              <span className="block text-[17px] font-medium">{o.label}</span>
              {o.hint ? <span className="block text-[13px] text-muted-foreground">{o.hint}</span> : null}
            </span>
            <span className={cn("grid h-8 w-8 shrink-0 place-items-center rounded-full", on ? "bg-brand text-brand-foreground" : "border-2 border-border")}>{on ? <Check className="h-4 w-4" strokeWidth={3} aria-hidden="true" /> : null}</span>
          </button>
        );
      })}
    </div>
  );
}

/** A time you change with two big buttons, a quarter of an hour at a time. */
function TimeStep({ label, value, onChange }: { label?: string; value: string; onChange: (v: string) => void }) {
  const { t } = useSession();
  const round = "grid h-16 w-16 shrink-0 place-items-center rounded-full bg-secondary text-foreground transition-transform hover:bg-muted active:scale-90";
  return (
    <div className="rounded-[24px] border border-border bg-card p-5">
      {label ? <p className="mb-3 text-center text-[15px] text-muted-foreground">{label}</p> : null}
      <div className="flex items-center justify-between gap-3">
        <button type="button" className={round} aria-label={`${label ?? ""} ${t("set.earlier")}`} onClick={() => onChange(step(value, -15))}><Minus className="h-6 w-6" aria-hidden="true" /></button>
        <output aria-live="polite" className="whitespace-nowrap font-display text-[34px] uppercase leading-none sm:text-[46px]">{clock12(value)}</output>
        <button type="button" className={round} aria-label={`${label ?? ""} ${t("set.later")}`} onClick={() => onChange(step(value, 15))}><Plus className="h-6 w-6" aria-hidden="true" /></button>
      </div>
    </div>
  );
}

function SaveButton({ busy, disabled, onClick }: { busy: boolean; disabled?: boolean; onClick: () => void }) {
  const { t } = useSession();
  return <Button size="lg" className="mt-6 h-16 w-full rounded-full text-[17px]" loading={busy} disabled={disabled} onClick={onClick}>{t("common.save")}</Button>;
}

function DaysEditor({ value, busy, save }: { value: string; busy: boolean; save: Save }) {
  const { lang } = useSession();
  const [days, setDays] = useState(() => chosenDays(value));
  return (
    <>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {DAYS.map((d, i) => {
          const on = days.includes(i);
          return (
            <button key={d} type="button" aria-pressed={on} onClick={() => setDays((x) => (on ? x.filter((y) => y !== i) : [...x, i].sort()))} className={cn("flex h-[60px] items-center justify-center gap-2 rounded-[20px] border-2 text-[16px] font-medium transition-[background-color,border-color,transform] duration-200 active:scale-95", on ? "border-brand bg-brand text-brand-foreground" : "border-border bg-card hover:border-border-strong")}>
              {on ? <Check className="h-4 w-4" strokeWidth={3} aria-hidden="true" /> : null}
              {dayName(i, lang, "long")}
            </button>
          );
        })}
      </div>
      <SaveButton busy={busy} onClick={() => void save({ laundry_collection_days: days.map((i) => DAYS[i]).join(", ") })} />
    </>
  );
}

function CutoffEditor({ value, busy, save }: { value: string; busy: boolean; save: Save }) {
  const [time, setTime] = useState(value || "17:30");
  return (
    <>
      <TimeStep value={time} onChange={setTime} />
      <SaveButton busy={busy} onClick={() => void save({ parcel_transfer_cutoff: time })} />
    </>
  );
}

function FromTo({ from, to, busy, onSave, off }: { from: string; to: string; busy: boolean; onSave: (from: string, to: string) => void; off?: ReactNode }) {
  const { t } = useSession();
  const [a, setA] = useState(from);
  const [b, setB] = useState(to);
  return (
    <>
      <div className="grid gap-3">
        <TimeStep label={t("set.from")} value={a} onChange={setA} />
        <TimeStep label={t("set.until")} value={b} onChange={setB} />
      </div>
      <SaveButton busy={busy} disabled={a === b} onClick={() => onSave(a, b)} />
      {off}
    </>
  );
}

/** Names you add and take away: gates and floors. */
function NameList({ items, placeholder, busy, onAdd, onRemove, keepOne }: { items: Array<{ id: string; label: string }>; placeholder: string; busy: boolean; onAdd: (name: string) => Promise<void>; onRemove: (id: string) => void; keepOne?: boolean }) {
  const { t } = useSession();
  const [name, setName] = useState("");
  const taken = items.some((i) => i.label.toLowerCase() === name.trim().toLowerCase());
  return (
    <>
      <ul className="grid gap-3">
        {items.map((i) => (
          <li key={i.id} className="flex min-h-[64px] items-center gap-3 rounded-[20px] border border-border bg-card pl-5 pr-2">
            <span className="min-w-0 flex-1 truncate text-[17px] font-medium">{i.label}</span>
            {keepOne && items.length === 1 ? null : <button type="button" disabled={busy} onClick={() => onRemove(i.id)} aria-label={`${t("common.remove")} ${i.label}`} className="grid h-12 w-12 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"><X className="h-5 w-5" aria-hidden="true" /></button>}
          </li>
        ))}
      </ul>
      <form className="mt-4 flex gap-3" onSubmit={(e) => { e.preventDefault(); void onAdd(name.trim()).then(() => setName(""), () => undefined); }}>
        <Input value={name} onChange={(e) => setName(e.target.value.replace(/,/g, ""))} maxLength={40} placeholder={placeholder} aria-label={placeholder} className="h-14 flex-1 text-[16px]" />
        <Button type="submit" size="lg" className="h-14 rounded-full px-7" loading={busy} disabled={!name.trim() || taken}>{t("common.add")}</Button>
      </form>
    </>
  );
}

// ------------------------------------------------------------------ the page

type Item = { key: string; icon: LucideIcon; label: string; value: string; ask: string; hint?: string; body: ReactNode; alert?: boolean };
type Group = { key: string; title: string; icon: LucideIcon; items: Item[] };

const rowClass = "flex min-h-[72px] w-full items-center gap-4 px-5 py-2.5 text-left transition-colors hover:bg-muted active:bg-secondary disabled:pointer-events-none";

export function SimpleSettings({ d, reload, advanced }: { d: SimpleSettingsData; reload: () => void; advanced: Array<{ key: "branches" | "archive" | "system"; body: ReactNode }> }) {
  const { t, lang, online } = useSession();
  const [layer, setLayer] = useState<{ key: string; origin: Origin } | null>(null);
  const [groupLayer, setGroupLayer] = useState<{ key: string; origin: Origin } | null>(null);
  const [busy, setBusy] = useState(false);
  const close = useCallback(() => setLayer(null), []);
  const closeGroup = useCallback(() => setGroupLayer(null), []);
  const v = d.values;

  const run = async (work: () => Promise<unknown>, stay = false) => {
    setBusy(true);
    try {
      await work();
      toastManager.add({ title: t("set.saved"), type: "success" });
      reload();
      if (!stay) close();
    } catch (e) {
      toastManager.add({ title: (e as Error).message, type: "error" });
      throw e;
    } finally {
      setBusy(false);
    }
  };
  const save: Save = (values) => run(() => runOp("settings.update", { values })).catch(() => undefined);
  const pick = (key: SettingKey, options: Array<{ value: string; label: string; hint?: string }>) => {
    // A value set earlier that is not one of the usual answers still shows as chosen.
    const all = !v[key] || options.some((o) => o.value === v[key]) ? options : [{ value: v[key], label: itemValue[key]?.() ?? v[key] }, ...options];
    return <Choices value={v[key]} options={all} busy={busy} onPick={(value) => (value === v[key] ? close() : void save({ [key]: value }))} />;
  };
  const itemValue: Partial<Record<SettingKey, () => string>> = {
    laundry_turnaround_hours: () => (Number(v.laundry_turnaround_hours) % 24 ? `${v.laundry_turnaround_hours} ${t("set.hours")}` : amount(t, Number(v.laundry_turnaround_hours) / 24)),
    lost_clothes_days: () => amount(t, Number(v.lost_clothes_days)),
    photo_retention_days: () => amount(t, Number(v.photo_retention_days)),
    correction_window_minutes: () => `${v.correction_window_minutes} ${t("set.minutes")}`,
  };
  const lengths = (days: number[], per = 1) => days.map((n) => ({ value: String(n * per), label: amount(t, n) }));

  const days = chosenDays(v.laundry_collection_days ?? "");
  const gates = names(v.gate_locations ?? "");
  const floors = d.floors.filter((f) => f.status === "active");
  const hours = hoursOf(v.working_hours ?? "");
  const windowSet = !!(v.parcel_collection_start && v.parcel_collection_end);

  const groups: Group[] = [
    {
      key: "laundry", title: t("nav.laundry"), icon: Shirt,
      items: [
        { key: "days", icon: CalendarDays, label: t("set.days.label"), value: days.length === 7 ? t("set.everyDay") : days.length ? days.map((i) => dayName(i, lang, "short")).join(", ") : t("set.notChosen"), ask: t("set.days.ask"), hint: t("set.days.hint"), body: <DaysEditor value={v.laundry_collection_days ?? ""} busy={busy} save={save} />, alert: !days.length },
        { key: "back", icon: Shirt, label: t("set.back.label"), value: itemValue.laundry_turnaround_hours!(), ask: t("set.back.ask"), body: pick("laundry_turnaround_hours", lengths([1, 2, 3, 4], 24)) },
        { key: "lost", icon: Clock, label: t("set.lost.label"), value: itemValue.lost_clothes_days!(), ask: t("set.lost.ask"), body: pick("lost_clothes_days", lengths([7, 14, 30, 60])) },
      ],
    },
    {
      key: "parcels", title: t("nav.parcels"), icon: PackageOpen,
      items: [
        { key: "cutoff", icon: Truck, label: t("set.cutoff.label"), value: v.parcel_transfer_cutoff ? clock12(v.parcel_transfer_cutoff) : t("set.notChosen"), ask: t("set.cutoff.ask"), hint: t("set.cutoff.hint"), body: <CutoffEditor value={v.parcel_transfer_cutoff ?? ""} busy={busy} save={save} />, alert: !v.parcel_transfer_cutoff },
        { key: "window", icon: PackageCheck, label: t("set.window.label"), value: windowSet ? `${clock12(v.parcel_collection_start)} – ${clock12(v.parcel_collection_end)}` : t("set.notChosen"), ask: t("set.window.ask"), body: <FromTo from={v.parcel_collection_start || "18:00"} to={v.parcel_collection_end || "20:00"} busy={busy} onSave={(a, b) => void save({ parcel_collection_start: a, parcel_collection_end: b })} />, alert: !windowSet },
        { key: "photos", icon: Camera, label: t("set.photos.label"), value: itemValue.photo_retention_days!(), ask: t("set.photos.ask"), hint: t("set.photos.hint"), body: pick("photo_retention_days", lengths([30, 60, 90, 180])) },
      ],
    },
    {
      key: "building", title: t("set.building"), icon: Building2,
      items: [
        {
          key: "floors", icon: Layers3, label: t("set.floors.label"), value: floors.length ? floors.map((f) => f.label).join(", ") : t("set.notChosen"), ask: t("set.floors.ask"), alert: !floors.length,
          body: (
            <NameList
              items={floors.map((f) => ({ id: f.floor_id, label: f.label }))}
              placeholder={t("set.floors.add")}
              busy={busy}
              onAdd={(label) => {
                // A floor removed earlier comes back instead of being made twice.
                const old = d.floors.find((f) => f.status !== "active" && f.label.toLowerCase() === label.toLowerCase());
                return run(() => runOp("floor.upsert", old ? { floor_id: old.floor_id, label: old.label, sort_order: old.sort_order, status: "active" } : { label, sort_order: d.floors.length + 1, status: "active" }), true);
              }}
              onRemove={(id) => { const f = d.floors.find((x) => x.floor_id === id)!; void run(() => runOp("floor.upsert", { floor_id: id, label: f.label, sort_order: f.sort_order, status: "inactive" }), true).catch(() => undefined); }}
            />
          ),
        },
        {
          key: "gates", icon: DoorOpen, label: t("set.gates.label"), value: gates.join(", "), ask: t("set.gates.ask"),
          body: <NameList keepOne items={gates.map((g) => ({ id: g, label: g }))} placeholder={t("set.gates.add")} busy={busy} onAdd={(g) => run(() => runOp("settings.update", { values: { gate_locations: [...gates, g].join(", ") } }), true)} onRemove={(id) => void run(() => runOp("settings.update", { values: { gate_locations: gates.filter((g) => g !== id).join(", ") } }), true).catch(() => undefined)} />,
        },
      ],
    },
    {
      key: "staff", title: t("nav.staff"), icon: Handshake,
      items: [
        { key: "mistakes", icon: Pencil, label: t("set.mistakes.label"), value: itemValue.correction_window_minutes!(), ask: t("set.mistakes.ask"), hint: t("set.mistakes.hint"), body: pick("correction_window_minutes", [5, 15, 30, 60].map((n) => ({ value: String(n), label: `${n} ${t("set.minutes")}` }))) },
        { key: "accept", icon: Handshake, label: t("set.accept.label"), value: t(v.staff_handover_requires_acceptance === "true" ? "set.yes" : "set.no"), ask: t("set.accept.ask"), body: pick("staff_handover_requires_acceptance", [{ value: "false", label: t("set.no"), hint: t("set.accept.no") }, { value: "true", label: t("set.yes"), hint: t("set.accept.yes") }]) },
        {
          key: "hours", icon: Clock, label: t("set.hours.label"), value: hours ? `${clock12(hours[0])} – ${clock12(hours[1])}` : t("set.off"), ask: t("set.hours.ask"), hint: t("set.hours.hint"),
          body: <FromTo from={hours?.[0] ?? "06:00"} to={hours?.[1] ?? "22:00"} busy={busy} onSave={(a, b) => void save({ working_hours: `${a}-${b}` })} off={hours ? <Button size="lg" variant="outline" className="mt-3 h-14 w-full rounded-full" disabled={busy} onClick={() => void save({ working_hours: "" })}>{t("set.turnOff")}</Button> : null} />,
        },
      ],
    },
  ];

  const icons = { branches: Building2, archive: Archive, system: Activity };
  const extra: Item[] = advanced.map((a) => ({ key: a.key, icon: icons[a.key], label: t(`set.adv.${a.key}`), value: "", ask: t(`set.adv.${a.key}`), body: a.body }));
  const current = [...groups.flatMap((g) => g.items), ...extra].find((i) => i.key === layer?.key);
  const wide = !!layer && extra.some((i) => i.key === layer.key);
  const openItem = (key: string) => (e: MouseEvent<HTMLElement>) => setLayer({ key, origin: originOf(e) });

  const list = (items: Item[], across = false) => (
    <ul className={across ? "grid grid-cols-3 divide-x divide-border" : "divide-y divide-border"}>
      {items.map((i) => (
        <li key={i.key}>
          <button type="button" aria-haspopup="dialog" disabled={!d.canEdit && !extra.includes(i)} onClick={openItem(i.key)} className={rowClass}>
            <i.icon className="h-5 w-5 shrink-0 text-brand" strokeWidth={1.8} aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className={cn("block truncate", i.value ? "text-[13px] text-muted-foreground" : "text-[16px] font-medium")}>{i.label}</span>
              {i.value ? <span className={cn("block truncate text-[17px] font-medium", i.alert && "text-brand")}>{i.value}</span> : null}
            </span>
            {d.canEdit || extra.includes(i) ? <ChevronRight className="h-4 w-4 shrink-0 text-faint" aria-hidden="true" /> : null}
          </button>
        </li>
      ))}
    </ul>
  );
  const shown = [...groups, ...(extra.length ? [{ key: "advanced", title: t("set.advanced"), icon: Wrench, items: extra }] : [])];
  const openGroup = shown.find((g) => g.key === groupLayer?.key);

  return (
    <>
      {/* Phone: one button for each part, so the page never scrolls. */}
      <div className="grid gap-3 md:hidden">
        {shown.map((g, i) => (
          <Rise key={g.key} i={i}>
            <button type="button" aria-haspopup="dialog" onClick={(e) => setGroupLayer({ key: g.key, origin: originOf(e) })} className="flex min-h-[72px] w-full items-center gap-4 rounded-[22px] border border-border bg-card px-5 text-left transition-transform active:scale-[0.985]">
              <g.icon className="h-6 w-6 shrink-0 text-brand" strokeWidth={1.8} aria-hidden="true" />
              <span className="flex-1 text-[16px] font-medium">{g.title}</span>
              {d.canEdit && g.items.some((x) => x.alert) ? <span className="text-[13px] font-medium text-brand">{t("set.notChosen")}</span> : null}
              <ChevronRight className="h-4 w-4 shrink-0 text-faint" aria-hidden="true" />
            </button>
          </Rise>
        ))}
      </div>

      {/* Tablet and desktop: everything that is set, at a glance. */}
      <div className="hidden items-start gap-4 md:grid md:grid-cols-2">
        {shown.map((g, i) => (
          <Rise key={g.key} i={i} className={g.key === "advanced" ? "md:col-span-2" : undefined}>
            <section aria-label={g.title} className="overflow-hidden rounded-[28px] border border-border bg-card">
              {g.key === "advanced" ? list(g.items, g.items.length === 3) : (
                <>
                  <h2 className="px-5 pb-3 pt-5 font-display text-[22px] uppercase leading-none lg:text-[26px]">{g.title}</h2>
                  <div className="border-t border-border">{list(g.items)}</div>
                </>
              )}
            </section>
          </Rise>
        ))}
      </div>
      {!online ? <p className="mt-4 text-[13px] text-muted-foreground">{t("common.offlineBlocked")}</p> : null}

      <LayerSheet open={!!openGroup} origin={groupLayer?.origin ?? null} onBack={closeGroup} title={openGroup?.title}>
        <div className="px-4 pt-2"><div className="overflow-hidden rounded-[24px] border border-border bg-card">{openGroup ? list(openGroup.items) : null}</div></div>
      </LayerSheet>
      <LayerSheet open={!!current} origin={layer?.origin ?? null} onBack={close} title={current?.label}>
        <div className={cn("mx-auto w-full px-4 pb-10 pt-4 sm:px-6", wide ? "max-w-[1200px]" : "max-w-[640px] md:pt-10")}>
          {current && !wide ? (
            <div className="mb-6 text-center">
              <p className="text-balance text-[22px] font-medium leading-tight md:text-[28px]">{current.ask}</p>
              {current.hint ? <p className="mx-auto mt-2 max-w-[44ch] text-[14.5px] text-muted-foreground">{current.hint}</p> : null}
            </div>
          ) : null}
          {current?.body}
        </div>
      </LayerSheet>
    </>
  );
}
