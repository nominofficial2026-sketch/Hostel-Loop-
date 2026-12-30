import { requirePage } from "@/lib/server/page";
import { Collect } from "@/components/features/parcels/Collect";
export const metadata = { title: "Student collection" };
export default async function Page() {
  await requirePage("parcel.collect");
  return <Collect />;
}
