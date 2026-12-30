import "server-only";
import path from "node:path";
import { AppError } from "./errors";
import { readInstall, type InstallMode } from "./install";
import type { GoogleCredentials } from "./google-auth";

export type StorageMode = "google" | "local";

export interface ServerConfig {
  storage: StorageMode;
  production: boolean;
  sessionSecret: string;
  centralWorkbookId: string;
  credentialsWorkbookId: string;
  google: GoogleCredentials | null;
  /** Where the guided setup has got to (setup → testing → live). */
  installMode: InstallMode;
  /** True while a fresh install has no storage yet: only the setup wizard is served. */
  setupOnly: boolean;
  driveFolderId: string;
  driveArchiveFolderId: string;
  localDataDir: string;
  seedDemo: boolean;
  instanceId: string;
  quota: { readPerMinute: number; writePerMinute: number };
  refreshSeconds: number;
  commitIntervalMs: number;
  simulateLatencyMs: number;
  simulateQuota: boolean;
}

let cached: ServerConfig | null = null;

function intEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

/**
 * Reads configuration once. Production refuses unsafe settings instead of silently degrading:
 * it requires Google storage, a strong session secret and service-account credentials.
 */
export function getConfig(): ServerConfig {
  if (cached) return cached;
  const production = process.env.NODE_ENV === "production" && process.env.HL_ALLOW_LOCAL_IN_PRODUCTION !== "1";
  const install = readInstall();
  // Google credentials: a robot key from the environment, else "Sign in with Google" from setup.
  const envEmail = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL ?? "";
  const envKey = (process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY ?? "").replace(/\\n/g, "\n");
  const google: GoogleCredentials | null =
    envEmail && envKey
      ? { kind: "service", clientEmail: envEmail, privateKey: envKey }
      : install.google?.refreshToken
        ? { kind: "oauth", clientId: install.google.clientId, clientSecret: install.google.clientSecret, refreshToken: install.google.refreshToken, email: install.google.email ?? "" }
        : null;
  const installed = install.storage;
  const hasEnvStorage = !!process.env.HL_CENTRAL_WORKBOOK_ID;
  // A fresh install with no storage yet boots in setup-only mode (in-memory, nothing kept) so
  // the admin can reach the wizard even on a production host.
  const setupOnly = !process.env.HL_STORAGE && !hasEnvStorage && !(installed && google);
  const storage = (process.env.HL_STORAGE ?? (setupOnly ? "local" : production || installed ? "google" : "local")) as StorageMode;
  if (storage !== "google" && storage !== "local") throw new AppError(500, "CONFIG_INVALID", "HL_STORAGE must be 'google' or 'local'.");

  const sessionSecret = process.env.SESSION_SECRET ?? (production ? "" : "local-development-session-secret-not-for-production-use");
  if (sessionSecret.length < 32) {
    throw new AppError(500, "CONFIG_INVALID", "SESSION_SECRET must be at least 32 characters.");
  }

  if (production && storage !== "google" && !setupOnly) throw new AppError(500, "CONFIG_INVALID", "Production must use HL_STORAGE=google.");
  const centralWorkbookId = process.env.HL_CENTRAL_WORKBOOK_ID ?? installed?.centralWorkbookId ?? "local-central";
  const driveFolderId = process.env.HL_DRIVE_PHOTO_FOLDER_ID ?? installed?.photosFolderId ?? "";
  if (storage === "google") {
    if (!google) throw new AppError(500, "CONFIG_INVALID", "Google storage needs Google credentials: finish setup (Sign in with Google) or set GOOGLE_SERVICE_ACCOUNT_EMAIL and GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY.");
    if (centralWorkbookId === "local-central") throw new AppError(500, "CONFIG_INVALID", "Google storage needs a central spreadsheet: finish setup or set HL_CENTRAL_WORKBOOK_ID.");
    if (!driveFolderId) throw new AppError(500, "CONFIG_INVALID", "Google storage needs a private Drive folder for parcel photos: finish setup or set HL_DRIVE_PHOTO_FOLDER_ID.");
  }

  cached = {
    storage,
    production,
    sessionSecret,
    centralWorkbookId,
    credentialsWorkbookId: process.env.HL_CREDENTIALS_WORKBOOK_ID ?? installed?.credentialsWorkbookId ?? "",
    google,
    installMode: install.mode,
    setupOnly,
    driveFolderId,
    driveArchiveFolderId: process.env.HL_DRIVE_ARCHIVE_FOLDER_ID ?? installed?.archiveFolderId ?? "",
    // Runtime-only path (local development data); excluded from build tracing.
    localDataDir: path.resolve(/* turbopackIgnore: true */ process.cwd(), process.env.HL_LOCAL_DATA_DIR ?? ".data"),
    seedDemo: storage === "local" && !setupOnly && process.env.HL_SEED_DEMO === "1",
    instanceId: process.env.HL_INSTANCE_ID ?? `${process.pid}`,
    quota: {
      // Google's documented per-user (service account) limit is 60/min for reads and for writes.
      // Defaults keep headroom for the lease and for manual tools.
      readPerMinute: intEnv("HL_SHEETS_READS_PER_MINUTE", 50),
      writePerMinute: intEnv("HL_SHEETS_WRITES_PER_MINUTE", 50),
    },
    refreshSeconds: intEnv("HL_REFRESH_SECONDS", 300),
    commitIntervalMs: intEnv("HL_COMMIT_INTERVAL_MS", 250),
    simulateLatencyMs: intEnv("HL_SIMULATE_SHEETS_LATENCY_MS", 0),
    simulateQuota: process.env.HL_SIMULATE_SHEETS_QUOTA === "1",
  };
  return cached;
}

/** Test hook. */
export function resetConfigForTests(): void {
  cached = null;
}
