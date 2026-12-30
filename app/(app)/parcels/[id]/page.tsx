import { requirePage } from "@/lib/server/page";
import { ParcelDetail } from "@/components/features/parcels/ParcelDetail";
export const metadata = { title: "Parcel" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await requirePage("parcel.view");
  const { id } = await params;
  return <ParcelDetail id={decodeURIComponent(id)} />;
}
