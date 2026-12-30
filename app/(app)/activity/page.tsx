import { requirePage } from "@/lib/server/page";
import { Activity } from "@/components/features/records/Activity";
export const metadata = { title: "Activity History" };
export default async function Page() {
  await requirePage("dashboard.view");
  return <Activity />;
}
