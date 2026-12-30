import { requirePage } from "@/lib/server/page";
import { Activity } from "@/components/features/records/Activity";
export const metadata = { title: "Audit Log" };
export default async function Page() {
  await requirePage("audit.view");
  return <Activity audit />;
}
