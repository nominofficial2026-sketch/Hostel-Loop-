import { redirect } from "next/navigation";
import { getActor } from "@/lib/server/auth/actor";
export const dynamic = "force-dynamic";
export default async function Page() {
  redirect((await getActor({ allowLocked: true }).catch(() => null)) ? "/m/home" : "/m/sign-in");
}
