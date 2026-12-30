import "server-only";
import fs from "node:fs";
import path from "node:path";
import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

/**
 * Install configuration — what the guided setup collects, kept between restarts.
 *
 * One file, `install.json`, encrypted with AES-256-GCM under a key derived from SESSION_SECRET.
 * It holds the Google app keys the admin pasted, the refresh token from "Sign in with Google",
 * the IDs of the spreadsheets and Drive folders the app created, the mode
 * (setup → testing → live) and the hash of the one-time setup code.
 *
 * Location: HL_CONFIG_DIR (on Cloud Run, a mounted Cloud Storage bucket so it survives restarts),
 * else HL_LOCAL_DATA_DIR (.data). Google Sheets stays the only database: this file holds no
 * operational records, only the keys needed to reach Sheets and Drive.
 */
export type InstallMode = "setup" | "testing" | "live";

export interface InstallConfig {
  version: 1;
  mode: InstallMode;
  google?: { clientId: string; clientSecret: string; refreshToken?: string; email?: string; connectedAt?: string };
  storage?: {
    folderId: string;
    photosFolderId: string;
    archiveFolderId: string;
    centralWorkbookId: string;
    credentialsWorkbookId: string;
    branchWorkbookId: string;
    createdAt: string;
  };
  setupCodeHash?: string;
  liveAt?: string;
  android?: { packageName: string; sha256: string };
}

const EMPTY: InstallConfig = { version: 1, mode: "setup" };
let cache: InstallConfig | null = null;

function dir(): string {
  // Runtime-only path, excluded from build tracing.
  return path.resolve(/* turbopackIgnore: true */ process.cwd(), process.env.HL_CONFIG_DIR ?? process.env.HL_LOCAL_DATA_DIR ?? ".data");
}
export function installFilePath(): string {
  return path.join(dir(), "install.json");
}

function key(): Buffer {
  const secret = process.env.SESSION_SECRET ?? "local-development-session-secret-not-for-production-use";
  return scryptSync(secret, "hostel-loop/install-config/v1", 32);
}

function encrypt(obj: InstallConfig): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([c.update(JSON.stringify(obj), "utf8"), c.final()]);
  return JSON.stringify({ v: 1, iv: iv.toString("base64"), tag: c.getAuthTag().toString("base64"), data: data.toString("base64") });
}

function decrypt(text: string): InstallConfig {
  const box = JSON.parse(text) as { iv: string; tag: string; data: string };
  const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(box.iv, "base64"));
  d.setAuthTag(Buffer.from(box.tag, "base64"));
  const plain = Buffer.concat([d.update(Buffer.from(box.data, "base64")), d.final()]).toString("utf8");
  return { ...EMPTY, ...(JSON.parse(plain) as InstallConfig) };
}

/** Reads the install config (cached). A missing file means a fresh install. */
export function readInstall(): InstallConfig {
  if (cache) return cache;
  const file = installFilePath();
  if (!fs.existsSync(file)) {
    cache = { ...EMPTY };
    return cache;
  }
  try {
    cache = decrypt(fs.readFileSync(file, "utf8"));
  } catch {
    // Wrong SESSION_SECRET or a damaged file: refuse to guess; setup must be redone deliberately.
    throw new Error(`install.json could not be decrypted. SESSION_SECRET must match the one used during setup (${file}).`);
  }
  return cache;
}

/** Writes atomically (temp file + rename) so a crash never leaves half a config. */
export function writeInstall(next: InstallConfig): InstallConfig {
  const file = installFilePath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, encrypt(next), { mode: 0o600 });
  fs.renameSync(tmp, file);
  cache = next;
  return next;
}

export function updateInstall(patch: (c: InstallConfig) => InstallConfig): InstallConfig {
  return writeInstall(patch(structuredClone(readInstall())));
}

export function resetInstallCacheForTests(): void {
  cache = null;
}

// ---------------------------------------------------------------- one-time setup code

const hashCode = (code: string) => createHash("sha256").update(`hostel-loop-setup:${code}`).digest("hex");

/**
 * Returns a fresh setup code and stores only its hash. Printed in the server console as a link,
 * so only whoever can see the server's console can start setup.
 */
export function issueSetupCode(): string {
  const code = randomBytes(9).toString("base64url");
  updateInstall((c) => ({ ...c, setupCodeHash: hashCode(code) }));
  return code;
}

export function checkSetupCode(code: string | undefined | null): boolean {
  const stored = readInstall().setupCodeHash;
  if (!code || !stored) return false;
  const a = Buffer.from(hashCode(code));
  const b = Buffer.from(stored);
  return a.length === b.length && timingSafeEqual(a, b);
}
