import type { NextRequest } from "next/server";
import { z } from "zod";
import { AppError, toErrorBody } from "@/lib/server/errors";
import { assertSameOrigin, json, readJson } from "@/lib/server/http";
import { requireSetupAccess, saveGoogleApp } from "@/lib/server/setup";

const body = z.object({ client_id: z.string().trim().min(10).max(200), client_secret: z.string().trim().min(10).max(200) });

/** Wizard step 2a: save the Google app keys the admin created in Google Cloud. */
export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    requireSetupAccess(req);
    const p = body.safeParse(await readJson(req, 5_000));
    if (!p.success) throw new AppError(422, "VALIDATION_ERROR", "Paste both the Client ID and the Client secret.", { retryable: false });
    saveGoogleApp(p.data.client_id, p.data.client_secret);
    return json({ ok: true, data: { saved: true } });
  } catch (error) {
    const { status, body: b } = toErrorBody(error);
    return json(b, status);
  }
}
