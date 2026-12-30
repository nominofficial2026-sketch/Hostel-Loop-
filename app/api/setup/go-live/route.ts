import { route } from "@/lib/server/http";
import { AppError } from "@/lib/server/errors";
import { goLive } from "@/lib/server/setup";

/** Go live — only for someone with the central settings permission, signed in. */
export const POST = route(async ({ actor }) => {
  if (!actor.permissions.has("settings.central.manage")) throw new AppError(403, "FORBIDDEN", "Only the central administrator can take Hostel Loop live.", { retryable: false });
  return goLive(actor.staffId);
});
