import { requirePage } from "@/lib/server/page";
import { Dashboard } from "@/components/features/home/Dashboard";
export const metadata = { title: "Dashboard" };
export default async function Page() {
  await requirePage("dashboard.view");
  return <Dashboard />;
}
