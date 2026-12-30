import type { NextRequest } from "next/server";
import { z } from "zod";
import { getRuntime } from "@/lib/server/runtime";
import { AppError, toErrorBody } from "@/lib/server/errors";
import { assertSameOrigin, clientIp, json, rateLimit, readJson, setSession } from "@/lib/server/http";
import { getSession } from "@/lib/server/auth/actor";
import { checkPin } from "@/lib/server/auth/pin-check";

/** Resumes a quick-locked session with the same person's PIN (wrong PINs count toward lockout). */
export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const runtime = await getRuntime();
    const s = await getSession();
    if (!s) throw new AppError(401, "NOT_SIGNED_IN", "Your session has ended. Please sign in again.", { retryable: false });
    rateLimit(`unlock:${s.session.sub}`, 12, 15 * 60 * 1000);
    const parsed = z.object({ pin: z.string().max(12) }).safeParse(await readJson(req, 2_000));
    if (!parsed.success) throw new AppError(422, "VALIDATION_ERROR", "Enter your 6-digit PIN.", { retryable: false });
    await checkPin(runtime, s.staff, parsed.data.pin, { ip: clientIp(req), device: req.headers.get("user-agent") ?? "", purpose: "unlock" });
    const res = json({ ok: true });
    setSession(req, res, runtime, { ...s.session, act: Date.now() });
    return res;
  } catch (error) {
    const { status, body } = toErrorBody(error);
    return json(body, status);
  }
}
