import { Suspense } from "react";
import { requirePage } from "@/lib/server/page";
import { LaundryCycles } from "@/components/features/laundry/LaundryCycles";
export const metadata = { title: "Laundry progress" };
export default async function Page() {
  await requirePage("laundry.view");
  return <Suspense><LaundryCycles /></Suspense>;
}
