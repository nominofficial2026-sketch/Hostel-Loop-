import { redirect } from "next/navigation";
import { getActor, getSession } from "@/lib/server/auth/actor";
import { sessionLocked } from "@/lib/server/auth/session";
import { getRuntime } from "@/lib/server/runtime";
import { buildMe } from "@/lib/server/me";
import { SessionProvider } from "@/components/providers/SessionProvider";
import { MobileShell } from "@/mobile/components/MobileShell";
export const dynamic = "force-dynamic";
/** Same session, lock screen and permissions as the tablet/desktop app; only the frame differs. */
export default async function Layout({ children }: { children: React.ReactNode }) {
  const actor = await getActor({ allowLocked: true });
  if (!actor) redirect("/m/sign-in");
  const s = await getSession();
  return (
    <SessionProvider initial={buildMe(await getRuntime(), actor)} initiallyLocked={!!s && sessionLocked(s.session)}>
      <MobileShell>{children}</MobileShell>
    </SessionProvider>
  );
}
