import { requirePage } from "@/lib/server/page";
import { RegisterGate } from "@/components/features/parcels/RegisterGate";
export const metadata = { title: "Register a parcel" };
export default async function Page() {
  await requirePage("parcel.register");
  return <RegisterGate />;
}
