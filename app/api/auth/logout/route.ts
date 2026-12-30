import type { NextRequest } from "next/server";
import { assertSameOrigin, json } from "@/lib/server/http";
import { toErrorBody } from "@/lib/server/errors";
import { getSession } from "@/lib/server/auth/actor";
import { endDevice } from "@/lib/server/auth/devices";
import { SESSION_COOKIE } from "@/lib/server/auth/session";
import { getRuntime } from "@/lib/server/runtime";

/** Sign-out always clears the cookie, even if the session already expired. A trusted device is forgotten too. */
export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
  } catch (error) {
    const { status, body } = toErrorBody(error);
    return json(body, status);
  }
  try {
    const s = await getSession();
    const device = s?.session.dev;
    if (s && device) await (await getRuntime()).centralWriter.submit((tx) => endDevice(tx, device, s.session.sub, new Date().toISOString()));
  } catch (error) {
    console.error("[hostel-loop] could not end the trusted device:", error instanceof Error ? error.message : error);
  }
  const res = json({ ok: true });
  res.cookies.set(SESSION_COOKIE, "", { httpOnly: true, sameSite: "strict", path: "/", maxAge: 0, secure: process.env.NODE_ENV === "production" });
  res.headers.set("Clear-Site-Data", '"cache"');
  return res;
}
