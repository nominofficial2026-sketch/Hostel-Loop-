import { requirePage } from "@/lib/server/page";
import { AdminSettings } from "@/components/features/admin/Settings";
export const metadata = { title: "Branch Settings" };
export default async function Page() {
  await requirePage("settings.view", "settings.branch.manage", "settings.central.manage");
  return <AdminSettings />;
}
