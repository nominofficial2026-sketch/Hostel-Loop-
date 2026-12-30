import type { NextRequest } from "next/server";
import { z } from "zod";
import { getRuntime } from "@/lib/server/runtime";
import { AppError, toErrorBody } from "@/lib/server/errors";
import { assertSameOrigin, clientIp, json, rateLimit, readJson, setSession } from "@/lib/server/http";
import { newSession } from "@/lib/server/auth/session";
import { actorFromStaff } from "@/lib/server/auth/actor";
import { checkPin } from "@/lib/server/auth/pin-check";
import { trustDevice } from "@/lib/server/auth/devices";
import { num } from "@/lib/server/ops/types";

const body = z.object({ login_id: z.string().trim().toLowerCase().min(1).max(60), pin: z.string().max(12), trust: z.boolean().default(false) });

/** Staff ID + 6-digit PIN (confirmed for everyone). */
export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const parsed = body.safeParse(await readJson(req, 10_000));
    if (!parsed.success) throw new AppError(422, "VALIDATION_ERROR", "Enter your Staff ID and 6-digit PIN.", { retryable: false });
    const { login_id, pin, trust } = parsed.data;
    // Whole staff rooms share one NAT address at shift start: generous per-IP limit; brute force is
    // stopped by the per-account 5-attempt lockout.
    rateLimit(`login-ip:${clientIp(req)}`, 600, 15 * 60 * 1000);
    rateLimit(`login-id:${login_id}`, 12, 15 * 60 * 1000);

    const runtime = await getRuntime();
    const found = runtime.central.all("Staff").find((s) => s.login_id === login_id);
    const staff = await checkPin(runtime, found, pin, { ip: clientIp(req), device: req.headers.get("user-agent") ?? "", purpose: "sign-in" });
    const actor = actorFromStaff(runtime, staff);
    if (!actor) throw new AppError(401, "INVALID_CREDENTIALS", "Staff ID or PIN is not correct.", { retryable: false });

    // Which work this person does — used only to choose the welcome artwork (decided by permission, not role name).
    const does = (prefix: string) => [...actor.permissions].some((p) => p.startsWith(prefix));
    const focus = does("laundry.") && !does("parcel.") ? "laundry" : does("parcel.") && !does("laundry.") ? "parcel" : "both";
    const res = json({ ok: true, data: { mustChangePin: actor.mustChangePassword, needsLanguage: !actor.language, name: actor.name, focus } });
    const deviceId = trust ? await trustDevice(runtime, actor.staffId, req.headers.get("user-agent") ?? "") : "";
    setSession(req, res, runtime, newSession(actor.staffId, num(staff.auth_version), deviceId));
    return res;
  } catch (error) {
    const { status, body: b } = toErrorBody(error);
    return json(b, status);
  }
}
