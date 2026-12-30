import { requirePage } from "@/lib/server/page";
import { MobileHome } from "@/mobile/screens/MobileHome";
export const metadata = { title: "Home" };
export default async function Page() {
  await requirePage("dashboard.view");
  return <MobileHome />;
}
