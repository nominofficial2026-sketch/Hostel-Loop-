import { Suspense } from "react";
import { redirect } from "next/navigation";
import { can } from "@/lib/server/auth/actor";
import { requirePage } from "@/lib/server/page";
import { Laundry } from "@/components/features/laundry/Laundry";
export const metadata = { title: "Laundry" };
export default async function Page() {
  const actor = await requirePage("laundry.intake", "laundry.return", "laundry.view");
  if (!can(actor, "laundry.intake", "laundry.return")) redirect("/laundry/cycles"); // watching only
  return <Suspense><Laundry /></Suspense>;
}
