"use client";

import { useSession } from "@/components/providers/SessionProvider";
import { useData } from "@/lib/client/useData";

export interface HomeData {
  today: string;
  laundry: { intakeToday: number; returnToday: number; openCycles: number; outstandingQty: number; outstandingStudents: number } | null;
  parcels: { receivedToday: number; collectedToday: number; pendingPrevious: number; at_gate: number; in_transit: number; ready: number } | null;
  collectionWindow: { start: string; end: string; open: boolean | null };
  tasks: Array<{ kind: string; title: string; detail: string; href: string; at: string; tone: "warn" | "info" | "danger" }>;
  notifications: Array<{ id: string; title: string; body: string; created_at: string }>;
  recent: Array<{ id: string; at: string; actor: string; action: string; record_id: string }>;
}

/** What Home shows, worked out once for phone, tablet and desktop; only links and layout differ. */
export function useHome(device: "phone" | "wide") {
  const { t, can, online, outbox } = useSession();
  const q = useData<HomeData>("/api/data/dashboard", { pollMs: 30_000 });
  const { data } = q;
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
    can("parcel.batch.create", "parcel.batch.accept") && { href: "/transfers", title: t("nav.transfers"), caption: t("dash.actTransferSub") },
  ].filter(Boolean) as Array<{ href: string; title: string; caption: string }>;

  const sync: { state: "live" | "off" | "warn" | "bad"; label: string } = !online
    ? { state: "off", label: t("sync.offline") }
    : attention
      ? { state: "bad", label: `${attention} ${t("sync.failed")}` }
      : waiting
        ? { state: "warn", label: `${waiting} ${t("sync.pending")}` }
        : { state: "live", label: t("sync.allSaved") };

  return { ...q, gauge, actions, sync };
}
