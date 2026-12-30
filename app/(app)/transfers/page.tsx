import { requirePage } from "@/lib/server/page";
import { Transfers } from "@/components/features/parcels/Transfers";
export const metadata = { title: "Parcel Transfers" };
export default async function Page() {
  await requirePage("parcel.batch.create", "parcel.batch.carry", "parcel.batch.accept", "parcel.handover", "parcel.handover.receive");
  return <Transfers />;
}
