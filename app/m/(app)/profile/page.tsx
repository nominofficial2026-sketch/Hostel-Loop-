import { requirePage } from "@/lib/server/page";
import { Account } from "@/components/features/account/Account";
export const metadata = { title: "My profile" };
export default async function Page() {
  await requirePage();
  return (
    <div className="min-h-0 flex-1 overflow-y-auto pb-4 pt-6 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      <Account />
    </div>
  );
}
