import { requirePage } from "@/lib/server/page";
import { Account } from "@/components/features/account/Account";
export const metadata = { title: "My profile" };
export default async function Page() {
  await requirePage();
  return <Account />;
}
