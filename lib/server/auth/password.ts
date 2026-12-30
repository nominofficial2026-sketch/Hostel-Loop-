import { randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";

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

const COMMON_PINS = new Set([
  "123456", "654321", "000000", "111111", "222222", "333333", "444444", "555555", "666666", "777777", "888888", "999999",
  "112233", "121212", "123123", "123321", "159753", "147258", "258369", "789456", "456789", "987654", "102030", "111222",
  "696969", "131313", "101010", "112211", "232323", "142536", "520520", "786786", "007007", "246810", "135790", "999000",
]);

/**
 * Strict PIN policy (confirmed): exactly 6 digits; rejects repeated, sequential, mirrored,
 * repeated-pair/triple, common and year-like PINs (1950–2029 at the start or end), and PINs
 * equal to digits of the person's own sign-in ID.
 */
export function pinProblems(pin: string, context: { loginId?: string } = {}): string[] {
  if (!/^\d{6}$/.test(pin)) return ["The PIN must be exactly 6 digits."];
  const d = pin.split("").map(Number);
  const problems: string[] = [];
  const steps = d.slice(1).map((x, i) => x - d[i]);
  if (new Set(d).size === 1) problems.push("Do not use the same digit six times.");
  else if (steps.every((s) => s === 1) || steps.every((s) => s === -1)) problems.push("Do not use digits in order (like 123456).");
  else if (COMMON_PINS.has(pin)) problems.push("This PIN is too common. Choose another.");
  else if (pin.slice(0, 2) === pin.slice(2, 4) && pin.slice(2, 4) === pin.slice(4, 6)) problems.push("Do not repeat the same two digits.");
  else if (pin.slice(0, 3) === pin.slice(3, 6)) problems.push("Do not repeat the same three digits.");
  else if (pin === pin.split("").reverse().join("")) problems.push("Do not use a mirrored PIN (like 123321).");
  if (new Set(d).size <= 2 && !problems.length) problems.push("Use at least three different digits.");
  const year = (s: string) => Number(s) >= 1950 && Number(s) <= 2029;
  if (!problems.length && (year(pin.slice(0, 4)) || year(pin.slice(2, 6)))) problems.push("Do not use a year (like a birth year) in your PIN.");
  const idDigits = (context.loginId ?? "").replace(/\D/g, "");
  if (!problems.length && idDigits.length >= 4 && (idDigits.includes(pin) || pin.includes(idDigits))) problems.push("Do not use numbers from your staff ID.");
  return problems;
}

/** One-time temporary PIN for an administrator to hand over in person. Always passes pinProblems. */
export function temporaryPin(): string {
  for (;;) {
    const bytes = randomBytes(6);
    const pin = Array.from(bytes, (b) => String(b % 10)).join("");
    if (pinProblems(pin).length === 0) return pin;
  }
}
