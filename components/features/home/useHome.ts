"use client";

import { useState } from "react";
import { useSession } from "@/components/providers/SessionProvider";
import { useData } from "@/lib/client/useData";
import { HANDS_ON } from "@/lib/shared/permissions";

export type Area = "laundry" | "parcels";
const AREA_KEY = "hl-home-area";
const PARCEL_TASKS = ["batch", "carry", "gate", "handover", "release"];

export interface HomeData {
  today: string;
  laundry: { intakeToday: number; returnToday: number; openCycles: number; outstandingQty: number; outstandingStudents: number } | null;
  parcels: { receivedToday: number; collectedToday: number; pendingPrevious: number; at_gate: number; in_transit: number; ready: number } | null;
  collectionWindow: { start: string; end: string; open: boolean | null };
  tasks: Array<{ kind: string; title: string; detail: string; href: string; at: string; tone: "warn" | "info" | "danger" }>;
  notifications: Array<{ id: string; title: string; body: string; created_at: string }>;
  missing: { students: number; clothes: number; rows: Array<{ id: string; member_id: string; room: string; count: number }> } | null;
  waiting: Array<{ parcel_id: string; member_id: string; name: string; room: string }> | null;
  /** Managers only: do the saved records agree with each other? */
  checks: Array<{ area: Area; key: string; count: number; examples: string[] }> | null;
  recent: Array<{ id: string; at: string; actor: string; action: string; record_id: string }>;
}

/** One dashboard's share of the numbers: nothing about parcels on laundry, and the other way round. */
function only(d: HomeData, area: Area): HomeData {
  const parcels = area === "parcels";
  return {
    ...d,
    laundry: parcels ? null : d.laundry,
    parcels: parcels ? d.parcels : null,
    missing: parcels ? null : d.missing,
    waiting: parcels ? d.waiting : null,
    tasks: d.tasks.filter((x) => PARCEL_TASKS.includes(x.kind) === parcels),
    recent: d.recent.filter((x) => x.action.startsWith(parcels ? "parcel." : "laundry.")),
  };
}

/** What Home shows, worked out once for phone, tablet and desktop; only links and layout differ. */
export function useHome(device: "phone" | "wide") {
  const { t, can, online, outbox } = useSession();
  const q = useData<HomeData>("/api/data/dashboard", { pollMs: 30_000 });
  const [area, setAreaState] = useState<Area>(() => (typeof window !== "undefined" && localStorage.getItem(AREA_KEY) === "parcels" ? "parcels" : "laundry"));
  const setArea = (a: Area) => {
    localStorage.setItem(AREA_KEY, a);
    setAreaState(a);
  };
  // Laundry and parcels are separate dashboards. Someone who works in both (a warden) switches
  // between them; only a manager, who works in neither, sees the two side by side.
  const both = !!q.data?.laundry && !!q.data?.parcels;
  const split = both && can(...HANDS_ON);
  const data = q.data && split ? only(q.data, area) : q.data;
  const phone = device === "phone";
  const waiting = outbox.saved_locally + outbox.pending + outbox.syncing;
  const attention = outbox.failed + outbox.conflict;

  const gauge = data?.laundry
    ? { done: data.laundry.returnToday, total: data.laundry.returnToday + data.laundry.outstandingQty, label: t("m.givenBack") }
    : data?.parcels
      ? { done: data.parcels.collectedToday, total: data.parcels.collectedToday + data.parcels.ready, label: t("m.handedOver") }
      : null;

  const actions = [
    can("laundry.intake") && { href: phone ? "/m/laundry" : "/laundry", title: t("dash.actIntake"), caption: t("laundry.intakeHelp") },
    can("laundry.return") && { href: phone ? "/m/laundry?mode=return" : "/laundry?mode=return", title: t("dash.actReturn"), caption: t("laundry.returnHelp") },
    can("parcel.register") && { href: phone ? "/m/register" : "/parcels", title: t("parcel.register"), caption: t("dash.actRegisterSub") },
    can("parcel.collect") && { href: phone ? "/m/collect" : "/parcels?tab=collect", title: t("parcel.collect"), caption: t("dash.actCollectSub") },
    can("parcel.batch.create", "parcel.batch.carry", "parcel.batch.accept") && { href: "/transfers", title: t("nav.transfers"), caption: t("dash.actTransferSub") },
  ].filter((a): a is { href: string; title: string; caption: string } => !!a && (!split || a.href.includes("laundry") === (area === "laundry")));

  const sync: { state: "live" | "off" | "warn" | "bad"; label: string } = !online
    ? { state: "off", label: t("sync.offline") }
    : attention
      ? { state: "bad", label: `${attention} ${t("sync.failed")}` }
      : waiting
        ? { state: "warn", label: `${waiting} ${t("sync.pending")}` }
        : { state: "live", label: t("sync.allSaved") };

  return { ...q, data, gauge, actions, sync, area: split ? area : null, setArea };
}
