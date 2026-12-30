import { Suspense } from "react";
import { requirePage } from "@/lib/server/page";
import { Search } from "@/components/features/records/Search";
export const metadata = { title: "Search" };
export default async function Page() {
  await requirePage();
  return <Suspense><Search /></Suspense>;
}
