import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { cookies } from "next/headers";
import { AppError, toErrorBody } from "./errors";
import { housekeepIfDue } from "./scheduler";
import { getRuntime, type Runtime } from "./runtime";
import { requireActor, type Actor } from "./auth/actor";
import { cookieOptions, decodeSession, encodeSession, SESSION_COOKIE, type SessionPayload } from "./auth/session";
import { noteDeviceUse } from "./auth/devices";

/**
 * Session cookies are "secure" (HTTPS-only) whenever the request really is HTTPS — always on
 * Cloud Run — but not on a plain http:// Wi-Fi address while testing, where the browser would
 * otherwise drop them and nobody could sign in.
 */
export function secureCookies(req: NextRequest, production: boolean): boolean {
  if (!production) return false;
  const proto = req.headers.get("x-forwarded-proto") ?? req.nextUrl.protocol.replace(":", "");
  return proto === "https";
}

const NO_STORE = { "Cache-Control": "no-store, private", "X-Content-Type-Options": "nosniff" };

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): NextResponse {
  return NextResponse.json(body, { status, headers: { ...NO_STORE, ...headers } });
}

/** Rejects cross-site mutations (defence in depth on top of SameSite=Strict cookies). */
export function assertSameOrigin(req: NextRequest): void {
  if (req.method === "GET" || req.method === "HEAD") return;
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") throw new AppError(403, "CROSS_SITE", "Request blocked.", { retryable: false });
  const origin = req.headers.get("origin");
  if (origin) {
    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
    try {
      if (new URL(origin).host !== host) throw new AppError(403, "CROSS_SITE", "Request blocked.", { retryable: false });
    } catch (e) {
      if (e instanceof AppError) throw e;
      throw new AppError(403, "CROSS_SITE", "Request blocked.", { retryable: false });
    }
  }
}

/** Writes the session cookie: short-lived on shared tablets, long-lived on a trusted device. */
export function setSession(req: NextRequest, res: NextResponse, runtime: Runtime, session: SessionPayload): void {
  res.cookies.set(SESSION_COOKIE, encodeSession(session, runtime.config.sessionSecret), cookieOptions(secureCookies(req, runtime.config.production), session));
}

/** Sliding inactivity window: user-initiated requests extend it; background polling does not. */
async function touchSession(req: NextRequest, res: NextResponse, runtime: Runtime): Promise<void> {
  if (req.headers.get("x-hl-background") === "1") return;
  const jar = await cookies();
  const session = decodeSession(jar.get(SESSION_COOKIE)?.value, runtime.config.sessionSecret);
  if (!session) return;
  if (Date.now() - session.act < 20_000) return;
  if (session.dev) void noteDeviceUse(runtime, session.dev);
  setSession(req, res, runtime, { ...session, act: Date.now() });
}

type Handler = (ctx: { req: NextRequest; actor: Actor; runtime: Runtime }) => Promise<unknown | NextResponse>;

/** Authenticated JSON route with uniform error handling. */
export function route(handler: Handler) {
  return async (req: NextRequest): Promise<NextResponse> => {
    try {
      assertSameOrigin(req);
      const runtime = await getRuntime();
      const actor = await requireActor();
      housekeepIfDue(runtime);
      const out = await handler({ req, actor, runtime });
      const res = out instanceof NextResponse ? out : json({ ok: true, data: out });
      await touchSession(req, res, runtime);
      return res;
    } catch (error) {
      const { status, body } = toErrorBody(error);
      return json(body, status);
    }
  };
}

export async function readJson(req: NextRequest, maxBytes = 2_000_000): Promise<unknown> {
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > maxBytes) throw new AppError(413, "TOO_LARGE", "The request is too large.", { retryable: false });
  try {
    return await req.json();
  } catch {
    throw new AppError(400, "BAD_JSON", "The request body is not valid JSON.", { retryable: false });
  }
}

/** Simple fixed-window limiter (per process). Used for sign-in and uploads. */
const buckets = new Map<string, { count: number; resetAt: number }>();
export function rateLimit(key: string, limit: number, windowMs: number): void {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || b.resetAt < now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    if (buckets.size > 20_000) for (const [k, v] of buckets) if (v.resetAt < now) buckets.delete(k);
    return;
  }
  b.count += 1;
  if (b.count > limit) throw new AppError(429, "TOO_MANY_REQUESTS", "Too many attempts. Wait a few minutes and try again.", { retryable: true });
}

export function clientIp(req: NextRequest): string {
  return (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || req.headers.get("x-real-ip") || "local";
}
