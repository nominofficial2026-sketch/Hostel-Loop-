import { requirePage } from "@/lib/server/page";
import { MemberHistory } from "@/components/features/records/MemberHistory";
export const metadata = { title: "Member history" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await requirePage("students.view");
  const { id } = await params;
  return <MemberHistory id={decodeURIComponent(id)} />;
}
