import { redirect } from "next/navigation";
import { getActor, getSession } from "@/lib/server/auth/actor";
import { sessionLocked } from "@/lib/server/auth/session";
import { getRuntime } from "@/lib/server/runtime";
import { buildMe } from "@/lib/server/me";
import { SessionProvider } from "@/components/providers/SessionProvider";
import { AppShell } from "@/components/shell/AppShell";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  // A quick-locked session still renders the shell, behind the PIN lock screen.
  const actor = await getActor({ allowLocked: true });
  if (!actor) redirect("/sign-in");
  const s = await getSession();
  const me = buildMe(await getRuntime(), actor);
  return (
    <SessionProvider initial={me} initiallyLocked={!!s && sessionLocked(s.session)}>
      <AppShell>{children}</AppShell>
    </SessionProvider>
  );
}
