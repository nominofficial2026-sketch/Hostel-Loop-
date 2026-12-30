import { randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { pinProblems } from "@/lib/shared/pin";

export { pinProblems };

/**
 * scrypt hashing for staff PINs (and any future passwords). Node built-in, memory-hard. Format:
 *   scrypt$N$r$p$<salt b64url>$<hash b64url>
 * Hashes are stored in the StaffCredentials tab, which can live in a separate workbook shared
 * only with the service account. Plaintext passwords are never stored or logged.
 */
const PARAMS = { N: 32768, r: 8, p: 1, keylen: 64, maxmem: 96 * 1024 * 1024 } as const;

function scrypt(password: string, salt: Buffer, keylen: number, opts: { N: number; r: number; p: number; maxmem: number }): Promise<Buffer> {
  return new Promise((resolve, reject) => scryptCb(password.normalize("NFKC"), salt, keylen, opts, (err, key) => (err ? reject(err) : resolve(key))));
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, PARAMS.keylen, PARAMS);
  return `scrypt$${PARAMS.N}$${PARAMS.r}$${PARAMS.p}$${salt.toString("base64url")}$${key.toString("base64url")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  try {
    const [alg, n, r, p, saltB64, hashB64] = stored.split("$");
    if (alg !== "scrypt") return false;
    const N = Number(n);
    const R = Number(r);
    const P = Number(p);
    if (!(N >= 1024 && N <= 1 << 20 && R >= 1 && R <= 32 && P >= 1 && P <= 16)) return false;
    const salt = Buffer.from(saltB64 ?? "", "base64url");
    const expected = Buffer.from(hashB64 ?? "", "base64url");
    if (salt.length < 8 || expected.length < 16) return false;
    const key = await scrypt(password, salt, expected.length, { N, r: R, p: P, maxmem: Math.max(PARAMS.maxmem, 256 * N * R) });
    return timingSafeEqual(key, expected);
  } catch {
    return false;
  }
}

let dummy: Promise<string> | null = null;
/** Spends the same time as a real check when the login ID is unknown (no account enumeration). */
export async function verifyDummy(password: string): Promise<false> {
  dummy ??= hashPassword("never-matches-0000");
  await verifyPassword(password, await dummy);
  return false;
}

/* ----------------------------------------------------------------------------- PINs */


/** One-time temporary PIN for an administrator to hand over in person. Always passes pinProblems. */
export function temporaryPin(): string {
  for (;;) {
    const bytes = randomBytes(6);
    const pin = Array.from(bytes, (b) => String(b % 10)).join("");
    if (pinProblems(pin).length === 0) return pin;
  }
}
