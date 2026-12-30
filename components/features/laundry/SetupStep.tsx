"use client";

import { Context } from "./types";
import { useSession } from "@/components/providers/SessionProvider";
import { ContinueButton } from "@/components/ui/ContinueButton";
import { Keypad, Select } from "@/components/ui/primitives";
import { BigEntry } from "@/components/features/parcels/parts";
import { usePhone } from "@/lib/client/usePhone";
import { normaliseRoom } from "@/lib/shared/validation";
import { cn } from "@/lib/utils";
import { useState } from "react";

export function SetupStep({ ctx, onStart }: { ctx: Context; onStart: (d: { cycleId: string; floorId: string; room: string }) => void }) {
  const { t } = useSession();
  const [cycleId, setCycleId] = useState(ctx.cycles.length === 1 ? ctx.cycles[0].cycle_id : "");
  const [floorId, setFloorId] = useState("");
  const [room, setRoom] = useState("");
  const roomOk = !!normaliseRoom(room);
  const phone = usePhone();
  if (phone) {
    const choice = (on: boolean) => cn("min-h-[50px] rounded-[18px] px-3 text-[15px] md:text-[18px] font-medium transition-colors duration-200", on ? "bg-brand text-brand-foreground" : "bg-background");
    return (
      <div className="stage-in flex min-h-0 flex-1 flex-col gap-2.5">
        <section className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto rounded-[28px] border border-border bg-card p-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="font-display text-[18px] md:text-[24px] uppercase leading-none">{t("job.whichFloor")}</h2>
          </div>
          {ctx.cycles.length > 1 ? (
            <Select aria-label={t("laundry.cycle")} value={cycleId} onChange={(e) => setCycleId(e.target.value)}>
              <option value="">{t("laundry.cycle")}</option>
              {ctx.cycles.map((c) => <option key={c.cycle_id} value={c.cycle_id}>{c.label}</option>)}
            </Select>
          ) : null}
          <div className={cn("grid flex-1 auto-rows-fr gap-2 [@media(max-height:740px)]:grid-cols-2", ctx.floors.length > 4 && "grid-cols-2")}>
            {ctx.floors.map((f) => <button key={f.floor_id} type="button" aria-pressed={floorId === f.floor_id} onClick={() => setFloorId(f.floor_id)} className={choice(floorId === f.floor_id)}>{f.label}</button>)}
          </div>
        </section>
        <section className="shrink-0 rounded-[28px] border border-border bg-card p-4">
          <label htmlFor="room" className="font-display text-[18px] md:text-[24px] uppercase leading-none">{t("job.whichRoom")}</label>
          <input id="room" value={room} onChange={(e) => setRoom(e.target.value.toUpperCase())} autoComplete="off" placeholder="204" aria-invalid={room.length > 0 && !roomOk} className="mt-2 h-[64px] w-full rounded-[16px] bg-background px-4 font-display text-[28px] md:text-[36px] outline-none placeholder:text-border-strong focus:shadow-[inset_0_0_0_2px_var(--brand)] focus-visible:outline-none" />
        </section>
        <ContinueButton type="button" className="shrink-0" disabled={!cycleId || !floorId || !roomOk} onClick={() => onStart({ cycleId, floorId, room: normaliseRoom(room)! })}>{t("laundry.start")}</ContinueButton>
      </div>
    );
  }
  return (
    <div className="fill space-y-4">
      <div className="grid items-stretch gap-4 md:grid-cols-2 xl:flex-1">
        <section className="stage-in flex flex-col rounded-[28px] border border-border bg-card p-6">
          <h2 className="font-display text-[20px] md:text-[28px] uppercase leading-none">{t("job.whichFloor")}</h2>
          <div className={cn("mt-5 grid flex-1 auto-rows-fr gap-3", ctx.floors.length > 4 && "grid-cols-2")}>
            {ctx.floors.map((f) => (
              <button key={f.floor_id} type="button" onClick={() => setFloorId(f.floor_id)} aria-pressed={floorId === f.floor_id} className={cn("min-h-[84px] rounded-[20px] px-4 text-[16px] md:text-[19px] font-medium transition-[background-color,transform] duration-200 active:scale-[0.97]", floorId === f.floor_id ? "bg-brand text-brand-foreground" : "bg-background hover:bg-secondary")}>{f.label}</button>
            ))}
          </div>
        </section>
        <div className="stage-in flex flex-col gap-3" style={{ animationDelay: "80ms" }}>
          <BigEntry id="room" className="flex-1" label={t("job.whichRoom")} value={room} placeholder="204" bad={room.length > 0 && !roomOk} onChange={setRoom} />
          <Keypad onKey={(k) => setRoom((v) => (k === "back" ? v.slice(0, -1) : (v + k).slice(0, 8)))} />
        </div>
      </div>
      {ctx.cycles.length > 1 ? (
        <div className="grid gap-3 md:grid-cols-2">
          {ctx.cycles.map((c) => (
            <button key={c.cycle_id} type="button" onClick={() => setCycleId(c.cycle_id)} aria-pressed={cycleId === c.cycle_id} className={cn("h-[72px] truncate rounded-full border-2 bg-card px-6 text-[15px] md:text-[17px] font-medium transition-colors duration-200", cycleId === c.cycle_id ? "border-brand" : "border-transparent")}>{c.label}</button>
          ))}
        </div>
      ) : null}
      <ContinueButton type="button" disabled={!cycleId || !floorId || !roomOk} onClick={() => onStart({ cycleId, floorId, room: normaliseRoom(room)! })}>{t("laundry.start")}</ContinueButton>
    </div>
  );
}
