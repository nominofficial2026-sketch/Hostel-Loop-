import { Suspense } from "react";
import { requirePage } from "@/lib/server/page";
import { Parcels } from "@/components/features/parcels/Parcels";
export const metadata = { title: "Parcels" };
export default async function Page() {
  await requirePage("parcel.register", "parcel.collect", "parcel.view");
  return <Suspense><Parcels /></Suspense>;
}
