import { NextResponse, type NextRequest } from "next/server";
import { googleCallback, OAUTH_STATE_COOKIE, origin, requireSetupAccess } from "@/lib/server/setup";

/** Google sends the admin back here with a one-time code; we swap it for long-term access. */
export async function GET(req: NextRequest) {
  const back = (q: string) => {
    const res = NextResponse.redirect(`${origin(req)}/setup${q}`);
    res.cookies.delete({ name: OAUTH_STATE_COOKIE, path: "/api/setup/google" });
    return res;
  };
  try {
    requireSetupAccess(req);
    const state = req.nextUrl.searchParams.get("state");
    if (!state || state !== req.cookies.get(OAUTH_STATE_COOKIE)?.value) return back("?google=" + encodeURIComponent("That sign-in link expired. Press Sign in with Google again."));
    const err = req.nextUrl.searchParams.get("error");
    if (err) return back("?google=" + encodeURIComponent(err === "access_denied" ? "Google sign-in was cancelled." : `Google said: ${err}`));
    const code = req.nextUrl.searchParams.get("code");
    if (!code) return back("?google=" + encodeURIComponent("Google did not send a sign-in code."));
    await googleCallback(req, code);
    return back("?google=connected");
  } catch (error) {
    return back("?google=" + encodeURIComponent(error instanceof Error ? error.message : "Google sign-in failed."));
  }
}
