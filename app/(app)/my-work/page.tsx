import { requirePage } from "@/lib/server/page";
import { MyWork } from "@/components/features/records/MyWork";
export const metadata = { title: "My Work" };
export default async function Page() {
  await requirePage("dashboard.view");
  return <MyWork />;
}
