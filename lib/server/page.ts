import "server-only";
import { notFound, redirect } from "next/navigation";
import type { Permission } from "@/lib/shared/permissions";
import { can, getActor, type Actor } from "./auth/actor";

/**
 * Server-side page guard. Pages a role cannot use return 404 (not just hidden from the menu);
 * the APIs behind them enforce the same permissions independently.
 */
export async function requirePage(...any: Permission[]): Promise<Actor> {
  // Locked sessions still render (behind the PIN lock screen); every API call is refused while locked.
  const actor = await getActor({ allowLocked: true });
  if (!actor) redirect("/sign-in");
  if (any.length && !can(actor, ...any)) notFound();
  return actor;
}
