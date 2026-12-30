"use client";

import { Collect } from "./Collect";
import { RegisterGate } from "./RegisterGate";
import { RoomQueues } from "./RoomQueues";
import { useSession } from "@/components/providers/SessionProvider";
import { PageHeader, Segmented } from "@/components/ui/primitives";
import Link from "next/link";
import { HandHelping, PackagePlus, Printer, Warehouse } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";

type Tab = "register" | "room" | "collect";

export function Parcels() {
  const { t, can } = useSession();
  const params = useSearchParams();
  const router = useRouter();
  const tabs: Array<{ value: Tab; label: string; icon: React.ReactNode }> = [
    ...(can("parcel.register") ? [{ value: "register" as Tab, label: t("parcel.register"), icon: <PackagePlus className="h-4 w-4" aria-hidden="true" /> }] : []),
    ...(can("parcel.view") ? [{ value: "room" as Tab, label: t("parcel.room"), icon: <Warehouse className="h-4 w-4" aria-hidden="true" /> }] : []),
    ...(can("parcel.collect") ? [{ value: "collect" as Tab, label: t("parcel.collect"), icon: <HandHelping className="h-4 w-4" aria-hidden="true" /> }] : []),
  ];
  const requested = params.get("tab") as Tab | null;
  const tab: Tab = tabs.find((x) => x.value === requested)?.value ?? tabs[0]?.value ?? "room";
  return (
    <div className="hl-fade-up fill">
      <PageHeader title={t("parcel.title")} actions={<>
        {can("parcel.collect", "parcel.batch.accept", "reports.view") ? <Link href="/parcels/notice" className="inline-flex h-12 items-center gap-2 rounded-full bg-card px-5 text-[14px] font-medium ring-1 ring-border hover:bg-muted"><Printer className="h-4 w-4" aria-hidden="true" /> {t("notice.button")}</Link> : null}
        {tabs.length > 1 ? <Segmented label={t("parcel.title")} value={tab} onChange={(v) => router.replace(`/parcels?tab=${v}`)} options={tabs} size="lg" /> : null}
      </>} />
      {tab === "register" ? <RegisterGate /> : tab === "collect" ? <Collect /> : <RoomQueues />}
    </div>
  );
}
