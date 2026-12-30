import { NextResponse, type NextRequest } from "next/server";
import { googleStartUrl, OAUTH_STATE_COOKIE, origin, requireSetupAccess } from "@/lib/server/setup";

/** Wizard step 2b: "Sign in with Google" — off to Google's consent screen. */
export async function GET(req: NextRequest) {
  try {
    requireSetupAccess(req);
    const { url, state } = googleStartUrl(req);
    const res = NextResponse.redirect(url);
    res.cookies.set(OAUTH_STATE_COOKIE, state, { httpOnly: true, sameSite: "lax", path: "/api/setup/google", maxAge: 600, secure: origin(req).startsWith("https:") });
    return res;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not start Google sign-in.";
    return NextResponse.redirect(`${origin(req)}/setup?google=${encodeURIComponent(message)}`);
  }
}
