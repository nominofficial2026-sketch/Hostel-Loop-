import { Suspense } from "react";
import { requirePage } from "@/lib/server/page";
import { Laundry } from "@/components/features/laundry/Laundry";
export const metadata = { title: "Laundry" };
export default async function Page() {
  await requirePage("laundry.intake", "laundry.return");
  return <Suspense><Laundry /></Suspense>;
}
