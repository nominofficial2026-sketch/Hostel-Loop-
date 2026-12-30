import { requirePage } from "@/lib/server/page";
import { ParcelNotice } from "@/components/features/parcels/ParcelNotice";
export const metadata = { title: "Parcel list for students" };
export default async function Page() {
  await requirePage("parcel.view");
  return <ParcelNotice />;
}
