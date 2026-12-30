import { requirePage } from "@/lib/server/page";
import { LostClothes } from "@/components/features/laundry/LostClothes";
export const metadata = { title: "Lost clothes" };
export default async function Page() {
  await requirePage("laundry.view", "laundry.return", "laundry.cycle.manage");
  return <LostClothes />;
}
