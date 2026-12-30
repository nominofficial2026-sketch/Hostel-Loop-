import { requirePage } from "@/lib/server/page";
import { MobileParcels } from "@/mobile/screens/MobileParcels";
export const metadata = { title: "Parcels" };
export default async function Page() {
  await requirePage("parcel.view");
  return <MobileParcels />;
}
