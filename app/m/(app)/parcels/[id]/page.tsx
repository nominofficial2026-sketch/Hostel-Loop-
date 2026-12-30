import { requirePage } from "@/lib/server/page";
import { MobileParcelDetail } from "@/mobile/screens/MobileParcelDetail";
export const metadata = { title: "Parcel" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await requirePage("parcel.view");
  return <MobileParcelDetail id={decodeURIComponent((await params).id)} />;
}
