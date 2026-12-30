import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const SESSION_COOKIE = "hl_session";
/** Confirmed requirement: automatic sign-out after 20 minutes of inactivity. */
export const INACTIVITY_MS = 20 * 60 * 1000;
/** Confirmed: shared tablets lock after 2 minutes idle; the same person resumes with their PIN. */
export const LOCK_MS = 2 * 60 * 1000;
/** A trusted device stays signed in until sign-out. 400 days unused is the longest a browser keeps a cookie. */
export const TRUSTED_MS = 400 * 24 * 60 * 60 * 1000;
/** Absolute session lifetime even with constant activity. */
const ABSOLUTE_MS = 12 * 60 * 60 * 1000;

export interface SessionPayload {
  sid: string;
  sub: string; // staff_id
  av: number; // auth_version — bumping it in the Staff tab revokes every session
  iat: number;
  act: number; // last user activity (ms)
  dev?: string; // trusted device: its row in TrustedDevices must still be active (checked in getSession)
}

function sign(data: string, secret: string): string {
  return createHmac("sha256", secret).update(data).digest("base64url");
}

export function encodeSession(payload: SessionPayload, secret: string): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${sign(body, secret)}`;
}

export function decodeSession(token: string | undefined, secret: string, now = Date.now()): SessionPayload | null {
  if (!token || token.length > 2000) return null;
  const [body, mac] = token.split(".");
  if (!body || !mac) return null;
  const expected = Buffer.from(sign(body, secret));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as SessionPayload;
    if (typeof p.sub !== "string" || typeof p.iat !== "number" || typeof p.act !== "number" || typeof p.av !== "number") return null;
    if (p.dev !== undefined && typeof p.dev !== "string") return null;
    if (p.dev) return now - p.act > TRUSTED_MS ? null : p;
    if (now - p.act > INACTIVITY_MS || now - p.iat > ABSOLUTE_MS) return null;
    return p;
  } catch {
    return null;
  }
}

export function newSession(staffId: string, authVersion: number, deviceId = "", now = Date.now()): SessionPayload {
  return { ...(deviceId ? { dev: deviceId } : {}), sid: randomBytes(12).toString("base64url"), sub: staffId, av: authVersion, iat: now, act: now };
}

export function cookieOptions(secure: boolean, session: SessionPayload) {
  return { httpOnly: true, secure, sameSite: "strict" as const, path: "/", maxAge: (session.dev ? TRUSTED_MS : INACTIVITY_MS) / 1000 };
}

/** "locked" once the last user activity is older than LOCK_MS (server-enforced, not just a screen overlay). */
export function sessionLocked(p: SessionPayload, now = Date.now()): boolean {
  return !p.dev && now - p.act > LOCK_MS;
}
