import { requirePage } from "@/lib/server/page";
import { Reports } from "@/components/features/admin/Reports";
export const metadata = { title: "Reports" };
export default async function Page() {
  await requirePage("reports.view");
  return <Reports />;
}
