import { NextResponse, type NextRequest } from "next/server";
import { enterWithCode, origin, SETUP_COOKIE, setupCookieValue } from "@/lib/server/setup";
import { getRuntime } from "@/lib/server/runtime";

/** The link printed in the server console lands here: a valid code opens the setup wizard. */
export async function GET(req: NextRequest) {
  await getRuntime(); // make sure a code has been issued
  const ok = enterWithCode(req.nextUrl.searchParams.get("code"));
  const res = NextResponse.redirect(`${origin(req)}/setup${ok ? "" : "?link=expired"}`);
  if (ok) res.cookies.set(SETUP_COOKIE, setupCookieValue(), { httpOnly: true, sameSite: "lax", path: "/", maxAge: 6 * 60 * 60, secure: origin(req).startsWith("https:") });
  return res;
}
