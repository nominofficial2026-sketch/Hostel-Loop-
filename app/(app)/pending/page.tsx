import { requirePage } from "@/lib/server/page";
import { Pending } from "@/components/features/records/Pending";
export const metadata = { title: "Pending Tasks" };
export default async function Page() {
  await requirePage("dashboard.view");
  return <Pending />;
}
