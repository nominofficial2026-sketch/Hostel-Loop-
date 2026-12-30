import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { appSecret, checkSetupCode, installFilePath, issueSetupCode, readInstall, resetInstallCacheForTests, writeInstall } from "@/lib/server/install";
import { getConfig, resetConfigForTests } from "@/lib/server/config";

const ENV_KEYS = ["HL_CONFIG_DIR", "SESSION_SECRET", "HL_STORAGE", "HL_CENTRAL_WORKBOOK_ID", "GOOGLE_SERVICE_ACCOUNT_EMAIL", "GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY", "HL_DRIVE_PHOTO_FOLDER_ID"];
let saved: Record<string, string | undefined> = {};

beforeEach(() => {
  saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  for (const k of ENV_KEYS) delete process.env[k];
  process.env.HL_CONFIG_DIR = path.join(os.tmpdir(), `hl-install-${randomUUID()}`);
  process.env.SESSION_SECRET = "install-test-secret-install-test-secret-01";
  resetInstallCacheForTests();
  resetConfigForTests();
});

afterEach(() => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  resetInstallCacheForTests();
  resetConfigForTests();
});

describe("install config", () => {
  it("starts as a fresh install when no file exists", () => {
    expect(readInstall()).toEqual({ version: 1, mode: "setup" });
  });

  it("round-trips and never stores secrets in plain text", () => {
    writeInstall({ version: 1, mode: "testing", google: { clientId: "123-abc.apps.googleusercontent.com", clientSecret: "very-secret-value", refreshToken: "refresh-token-value" } });
    const raw = fs.readFileSync(installFilePath(), "utf8");
    expect(raw).not.toContain("very-secret-value");
    expect(raw).not.toContain("refresh-token-value");
    resetInstallCacheForTests();
    expect(readInstall().google?.refreshToken).toBe("refresh-token-value");
    expect(readInstall().mode).toBe("testing");
  });

  it("refuses to read with a different SESSION_SECRET instead of guessing", () => {
    writeInstall({ version: 1, mode: "testing" });
    process.env.SESSION_SECRET = "a-completely-different-secret-value-123456";
    resetInstallCacheForTests();
    expect(() => readInstall()).toThrow(/could not be decrypted/);
  });

  it("without SESSION_SECRET makes a random secret for this computer, and still reads older local installs", () => {
    process.env.SESSION_SECRET = "local-development-session-secret-not-for-production-use"; // the old shared one
    writeInstall({ version: 1, mode: "testing" });
    delete process.env.SESSION_SECRET;
    resetInstallCacheForTests();
    expect(readInstall().mode).toBe("testing");
    const secret = appSecret();
    expect(secret.length).toBeGreaterThanOrEqual(40);
    expect(appSecret()).toBe(secret);
    expect(fs.readFileSync(path.join(process.env.HL_CONFIG_DIR!, "secret.key"), "utf8")).toBe(secret);
    process.env.SESSION_SECRET = "local-development-session-secret-not-for-production-use";
    resetInstallCacheForTests();
    expect(() => readInstall()).toThrow(); // saved again under the new secret
  });

  it("accepts only the latest one-time setup code", () => {
    const first = issueSetupCode();
    const second = issueSetupCode();
    expect(checkSetupCode(second)).toBe(true);
    expect(checkSetupCode(first)).toBe(false);
    expect(checkSetupCode("")).toBe(false);
    expect(checkSetupCode(null)).toBe(false);
  });
});

describe("config before and after setup", () => {
  it("boots in setup-only mode with no storage yet", () => {
    const c = getConfig();
    expect(c.setupOnly).toBe(true);
    expect(c.storage).toBe("local");
  });

  it("switches to Google storage once setup has connected Google and created the spreadsheets", () => {
    writeInstall({
      version: 1,
      mode: "testing",
      google: { clientId: "123-abc.apps.googleusercontent.com", clientSecret: "s3cret-value", refreshToken: "rt", email: "hostel@example.org" },
      storage: { folderId: "f", photosFolderId: "p", archiveFolderId: "a", centralWorkbookId: "central-id", credentialsWorkbookId: "cred-id", branchWorkbookId: "branch-id", createdAt: "2026-12-28T00:00:00Z" },
    });
    resetConfigForTests();
    const c = getConfig();
    expect(c.setupOnly).toBe(false);
    expect(c.storage).toBe("google");
    expect(c.centralWorkbookId).toBe("central-id");
    expect(c.credentialsWorkbookId).toBe("cred-id");
    expect(c.driveFolderId).toBe("p");
    expect(c.google).toMatchObject({ kind: "oauth", email: "hostel@example.org" });
  });

  it("lets environment settings override the install file (robot key deployments keep working)", () => {
    process.env.HL_STORAGE = "google";
    process.env.HL_CENTRAL_WORKBOOK_ID = "env-central";
    process.env.HL_DRIVE_PHOTO_FOLDER_ID = "env-photos";
    process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL = "robot@project.iam.gserviceaccount.com";
    process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY = "-----BEGIN PRIVATE KEY-----\\nabc\\n-----END PRIVATE KEY-----";
    resetConfigForTests();
    const c = getConfig();
    expect(c.google?.kind).toBe("service");
    expect(c.centralWorkbookId).toBe("env-central");
  });
});
