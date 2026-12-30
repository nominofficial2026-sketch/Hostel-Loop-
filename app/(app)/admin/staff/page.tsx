import { requirePage } from "@/lib/server/page";
import { AdminStaff } from "@/components/features/admin/Staff";
export const metadata = { title: "Staff and Permissions" };
export default async function Page() {
  await requirePage("staff.view", "staff.manage", "staff.manage.central");
  return <AdminStaff />;
}
