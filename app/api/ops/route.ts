import { json, readJson, route, setSession } from "@/lib/server/http";
import { dispatch, type DispatchInput } from "@/lib/server/ops/dispatch";
import { newSession } from "@/lib/server/auth/session";

/** The single mutation endpoint. Every operation is idempotent by operation_id. */
export const POST = route(async ({ req, actor, runtime }) => {
  const input = (await readJson(req)) as DispatchInput;
  const outcome = await dispatch(runtime, actor, input);
  const res = json({ ok: true, data: outcome });
  if (input.type === "staff.changePin" && outcome.status === "applied") {
    // Other sessions were revoked by bumping auth_version; keep this one signed in.
    const av = Number((outcome.result as { auth_version?: number }).auth_version ?? 0);
    setSession(req, res, runtime, newSession(actor.staffId, av, actor.deviceId));
  }
  return res;
});
