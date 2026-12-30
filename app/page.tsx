import { redirect } from "next/navigation";
import { getActor } from "@/lib/server/auth/actor";

export const dynamic = "force-dynamic";

export default async function Home() {
  const actor = await getActor().catch(() => null);
  redirect(actor ? "/dashboard" : "/sign-in");
}
