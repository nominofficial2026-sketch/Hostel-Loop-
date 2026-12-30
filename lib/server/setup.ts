import "server-only";
import http from "node:http";
import os from "node:os";
import type { AddressInfo } from "node:net";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { Readable } from "node:stream";
import type { NextRequest } from "next/server";
import { OAuth2Client } from "google-auth-library";
import { drive as driveClient } from "@googleapis/drive";
import { sheets as sheetsClient } from "@googleapis/sheets";
import { AppError } from "./errors";
import { getConfig, resetConfigForTests } from "./config";
import { checkSetupCode, issueSetupCode, readInstall, updateInstall, type InstallConfig } from "./install";
import { googleAuth, OAUTH_SCOPES, type GoogleCredentials } from "./google-auth";
import { getRuntime, restartRuntime } from "./runtime";

/**
 * Guided setup — the server side of the wizard at /setup.
 *
 *   1. access   — "Start" on the computer that runs the server (see `openLocalDoor`), or the
 *                 one-time link printed in its console; it sets a short-lived setup cookie.
 *   2. google   — the admin pastes the Google app keys, then "Sign in with Google" (offline access,
 *                 drive.file scope: the app can only see files it creates).
 *   3. storage  — one click creates the Drive folder, private photo and archive folders and the
 *                 spreadsheets; the server switches over to them.
 *   4. admin    — first administrator for all of Gurukul + first branch (existing /api/setup POST).
 *   5. testing  — friends on the same Wi-Fi can use it; data lands in the real spreadsheets.
 *   6. live     — one button: fresh records for every branch, practice staff paused, setup locked.
 */

export const SETUP_COOKIE = "hl_setup";
export const OAUTH_STATE_COOKIE = "hl_oauth_state";

const sign = (value: string) => createHmac("sha256", getConfig().sessionSecret).update(value).digest("base64url");

/** The setup cookie is a signature of the current setup-code hash: a new code invalidates old cookies. */
export function setupCookieValue(): string {
  return sign(`setup:${readInstall().setupCodeHash ?? ""}`);
}

function hasSetupAccess(req: NextRequest): boolean {
  const install = readInstall();
  if (install.mode === "live" || !install.setupCodeHash) return false;
  const got = req.cookies.get(SETUP_COOKIE)?.value ?? "";
  const want = setupCookieValue();
  return got.length === want.length && timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

export function requireSetupAccess(req: NextRequest): void {
  if (readInstall().mode === "live") throw new AppError(409, "ALREADY_LIVE", "Hostel Loop is live. Setup is closed.", { retryable: false });
  if (!hasSetupAccess(req)) throw new AppError(403, "SETUP_LINK_NEEDED", "Press Start on the computer that runs Hostel Loop.", { retryable: false });
}

export function enterWithCode(code: string | null): boolean {
  return checkSetupCode(code);
}

/** The address Google sends the admin back to. Must match the key's "Authorised redirect URI". */
function redirectUri(req: NextRequest): string {
  return `${origin(req)}/api/setup/google/callback`;
}

export function origin(req: NextRequest): string {
  const proto = req.headers.get("x-forwarded-proto") ?? req.nextUrl.protocol.replace(":", "");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? req.nextUrl.host;
  return `${proto}://${host}`;
}

/** Addresses other devices on the same Wi-Fi can open (for testing with friends). */
function lanUrls(port = Number(process.env.PORT ?? 3000)): string[] {
  const out: string[] = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list ?? []) if (a.family === "IPv4" && !a.internal) out.push(`http://${a.address}:${port}`);
  }
  return out;
}

export async function setupStatus(req: NextRequest) {
  const install = readInstall();
  const runtime = await getRuntime();
  const access = hasSetupAccess(req);
  const adminExists = runtime.central.count("Staff") > 0;
  const step = install.mode === "live" ? "live" : !install.google?.clientId ? "keys" : !install.google.refreshToken ? "connect" : !install.storage ? "storage" : !adminExists ? "admin" : "test";
  return {
    mode: install.mode,
    step,
    access,
    adminExists,
    // Only the computer running the server can reach this address.
    start: !access && !adminExists && door.port ? `http://127.0.0.1:${door.port}/start` : undefined,
    // Details only for whoever opened the setup link.
    ...(access
      ? {
          redirectUri: redirectUri(req),
          google: install.google ? { clientId: install.google.clientId, email: install.google.email ?? null, connected: !!install.google.refreshToken } : null,
          storage: install.storage
            ? {
                folderUrl: `https://drive.google.com/drive/folders/${install.storage.folderId}`,
                mainUrl: `https://docs.google.com/spreadsheets/d/${install.storage.centralWorkbookId}`,
                branchUrl: `https://docs.google.com/spreadsheets/d/${install.storage.branchWorkbookId}`,
              }
            : null,
          lan: lanUrls(),
        }
      : {}),
  };
}

// ---------------------------------------------------------------- step 2: Google

export function saveGoogleApp(clientId: string, clientSecret: string): void {
  if (!/^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/i.test(clientId.trim())) throw new AppError(422, "BAD_CLIENT_ID", "That Client ID doesn't look right. It ends with .apps.googleusercontent.com.", { retryable: false });
  if (clientSecret.trim().length < 10) throw new AppError(422, "BAD_CLIENT_SECRET", "Paste the Client secret shown next to the Client ID.", { retryable: false });
  updateInstall((c) => ({ ...c, google: { clientId: clientId.trim(), clientSecret: clientSecret.trim() } }));
}

export function googleStartUrl(req: NextRequest): { url: string; state: string } {
  const g = readInstall().google;
  if (!g?.clientId) throw new AppError(409, "KEYS_FIRST", "Save the Google app keys first.", { retryable: false });
  const state = randomBytes(18).toString("base64url");
  const client = new OAuth2Client({ clientId: g.clientId, clientSecret: g.clientSecret, redirectUri: redirectUri(req) });
  const url = client.generateAuthUrl({ access_type: "offline", prompt: "consent", scope: OAUTH_SCOPES, state, include_granted_scopes: true });
  return { url, state };
}

export async function googleCallback(req: NextRequest, code: string): Promise<void> {
  const g = readInstall().google;
  if (!g?.clientId) throw new AppError(409, "KEYS_FIRST", "Save the Google app keys first.", { retryable: false });
  const client = new OAuth2Client({ clientId: g.clientId, clientSecret: g.clientSecret, redirectUri: redirectUri(req) });
  const { tokens } = await client.getToken(code);
  if (!tokens.refresh_token) throw new AppError(400, "NO_REFRESH_TOKEN", "Google did not give long-term access. Remove Hostel Loop from your Google account's connected apps and try again.", { retryable: false });
  // Google lets people untick single permissions on its page.
  if (!(tokens.scope ?? "").split(" ").includes(DRIVE_SCOPE)) throw new AppError(400, "DRIVE_NOT_ALLOWED", "The Google Drive box was not ticked. Press the button again and tick every box Google shows.", { retryable: false });
  let email = "";
  if (tokens.id_token) {
    const ticket = await client.verifyIdToken({ idToken: tokens.id_token, audience: g.clientId });
    email = ticket.getPayload()?.email ?? "";
  }
  updateInstall((c) => ({ ...c, google: { ...c.google!, refreshToken: tokens.refresh_token!, email, connectedAt: new Date().toISOString() } }));
}

// ---------------------------------------------------------------- step 3: storage

const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";

/** Turns Google's long English errors into the one thing to do. */
export function plainGoogleError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  const e = error as { message?: string; response?: { data?: unknown } };
  const text = `${e?.message ?? ""} ${JSON.stringify(e?.response?.data ?? "")}`;
  const stop = (code: string, message: string) => new AppError(409, code, message, { retryable: false });
  if (/accessNotConfigured|SERVICE_DISABLED|has not been used in project|it is disabled/i.test(text))
    return /sheets/i.test(text) ? stop("SHEETS_OFF", "Google Sheets is still turned off. Turn it on, wait one minute, then try again.") : stop("DRIVE_OFF", "Google Drive is still turned off. Turn it on, wait one minute, then try again.");
  if (/invalid_client|unauthorized_client/i.test(text)) return stop("BAD_KEY", "Google does not know this key. Press “Change the key” and choose the key file again.");
  if (/invalid_grant/i.test(text)) return stop("SIGN_IN_AGAIN", "Google's permission has ended. Sign in with Google again.");
  if (/redirect_uri_mismatch/i.test(text)) return stop("BAD_ADDRESS", "The address in Google is different from this app's address. Press “Change the key” and paste the address again.");
  if (/ENOTFOUND|ECONNRESET|ETIMEDOUT|EAI_AGAIN|network/i.test(text)) return new AppError(503, "NO_INTERNET", "Google could not be reached. Check the internet and try again.");
  return new AppError(502, "GOOGLE_ERROR", "Google did not answer properly. Wait a minute and try again.");
}

const FOLDER = "application/vnd.google-apps.folder";
const SHEET = "application/vnd.google-apps.spreadsheet";

/**
 * Creates everything the app keeps in Google, inside one Drive folder owned by the connected
 * account. Nothing is shared publicly. Then the server switches over and lays out the tabs.
 */
export async function createStorage(): Promise<NonNullable<InstallConfig["storage"]>> {
  const install = readInstall();
  if (install.storage) return install.storage;
  const g = install.google;
  if (!g?.refreshToken) throw new AppError(409, "CONNECT_FIRST", "Sign in with Google first.", { retryable: false });
  const creds: GoogleCredentials = { kind: "oauth", clientId: g.clientId, clientSecret: g.clientSecret, refreshToken: g.refreshToken, email: g.email ?? "" };
  const auth = googleAuth(creds, OAUTH_SCOPES);
  const drive = driveClient({ version: "v3", auth, timeout: 60_000 });
  // Both services must answer before anything is made, so a refusal never leaves half a folder.
  await drive.files.list({ pageSize: 1, fields: "files(id)" });
  await sheetsClient({ version: "v4", auth, timeout: 60_000 }).spreadsheets.get({ spreadsheetId: "hostel-loop-check" }).catch((e: { status?: number; response?: { status?: number } }) => {
    if ((e.response?.status ?? e.status) !== 404) throw e; // "no such sheet" means Sheets is on
  });
  const make = async (name: string, mimeType: string, parent?: string) => {
    const res = await drive.files.create({ requestBody: { name, mimeType, ...(parent ? { parents: [parent] } : {}) }, fields: "id" });
    if (!res.data.id) throw new AppError(502, "DRIVE_CREATE_FAILED", `Google Drive did not create “${name}”.`);
    return res.data.id;
  };
  const folderId = await make("Hostel Loop", FOLDER);
  const photosFolderId = await make("Parcel photos (private)", FOLDER, folderId);
  const archiveFolderId = await make("Yearly archives", FOLDER, folderId);
  const centralWorkbookId = await make("Hostel Loop — Main records", SHEET, folderId);
  const credentialsWorkbookId = await make("Hostel Loop — Sign-in keys (do not share)", SHEET, folderId);
  const branchWorkbookId = await make("Hostel Loop — Branch records", SHEET, folderId);
  // A note in the folder so anyone browsing Drive knows what these files are.
  await drive.files.create({
    requestBody: { name: "READ ME — what these files are.txt", parents: [folderId], mimeType: "text/plain" },
    media: { mimeType: "text/plain", body: Readable.from(Buffer.from(README, "utf8")) },
    fields: "id",
  });
  const storage = { folderId, photosFolderId, archiveFolderId, centralWorkbookId, credentialsWorkbookId, branchWorkbookId, createdAt: new Date().toISOString() };
  updateInstall((c) => ({ ...c, storage, mode: "testing" }));
  resetConfigForTests();
  await restartRuntime(); // opens the new spreadsheets and lays out every tab
  return storage;
}

const README = `Hostel Loop keeps its records in these Google Sheets and photos in this folder.

- Hostel Loop — Main records: staff, branches, settings and the history of every change.
- Hostel Loop — Sign-in keys: scrambled PINs. Never share this file.
- Hostel Loop — Branch records: laundry and parcels for the branch.
- Parcel photos (private): photos taken at the gate. Not shared with anyone.

Please do not rename, move or edit these files by hand. The app writes to them.`;

// ---------------------------------------------------------------- step 6: go live

/**
 * Go live: every branch gets a fresh, empty records spreadsheet (the practice one stays in Drive,
 * renamed "(practice)"); staff created while testing are paused, except the central admins and
 * the person pressing the button; setup closes for good.
 */
export async function goLive(actorStaffId: string): Promise<{ branches: number; paused: number }> {
  const install = readInstall();
  if (install.mode === "live") throw new AppError(409, "ALREADY_LIVE", "Hostel Loop is already live.", { retryable: false });
  const runtime = await getRuntime();
  const now = new Date().toISOString();
  let branches = 0;
  let paused = 0;
  if (runtime.config.google?.kind === "oauth") {
    const drive = driveClient({ version: "v3", auth: googleAuth(runtime.config.google, OAUTH_SCOPES), timeout: 60_000 });
    const parent = install.storage?.folderId;
    for (const b of runtime.central.all("Branches").filter((r) => r.status === "active")) {
      const old = String(b.workbook_id ?? "");
      const fresh = await drive.files.create({ requestBody: { name: `Hostel Loop — ${b.branch_name} records`, mimeType: SHEET, ...(parent ? { parents: [parent] } : {}) }, fields: "id" });
      if (!fresh.data.id) throw new AppError(502, "DRIVE_CREATE_FAILED", "Google Drive did not create the live records spreadsheet.");
      if (old) await drive.files.update({ fileId: old, requestBody: { name: `Hostel Loop — ${b.branch_name} records (practice)` } }).catch(() => undefined);
      await runtime.centralWriter.submit((tx) => tx.update("Branches", String(b.branch_id), { workbook_id: fresh.data.id!, updated_at: now }));
      branches++;
    }
  }
  await runtime.centralWriter.submit((tx) => {
    for (const s of tx.all("Staff")) {
      if (s.status !== "active" || s.staff_id === actorStaffId || s.role === "central_super_admin") continue;
      tx.update("Staff", String(s.staff_id), { status: "inactive", updated_at: now });
      paused++;
    }
  });
  updateInstall((c) => ({ ...c, mode: "live", liveAt: now, setupCodeHash: undefined }));
  resetConfigForTests();
  await restartRuntime();
  return { branches, paused };
}

/** This process's setup code and the port of its "Start" door. Survives hot reloads. */
const door = ((globalThis as { __hlSetupDoor?: { code?: string; port?: number } }).__hlSetupDoor ??= {});

/**
 * What the wizard's "Start" button opens: a listener on 127.0.0.1 that forwards to the setup link.
 * The operating system only lets this computer reach it, so pressing Start proves the same thing
 * as reading the console. Checking an IP header instead would not: anyone can type a header.
 * Not opened online, where nobody sits at the server.
 */
async function openLocalDoor(appPort: number): Promise<void> {
  if (door.port || process.env.HL_PUBLIC_URL || process.env.K_SERVICE) return;
  const server = http.createServer((req, res) => {
    const known = req.method === "GET" && req.url === "/start" && req.headers.host === `127.0.0.1:${door.port}`;
    if (!known || !door.code) return void res.writeHead(404).end();
    res.writeHead(302, { location: `http://localhost:${appPort}/api/setup/enter?code=${door.code}`, "cache-control": "no-store", "referrer-policy": "no-referrer" }).end();
  });
  // Waited for, so the very first page already has its Start button.
  await new Promise<void>((ready) => {
    server.on("error", () => ready()); // the printed link still works
    server.listen(0, "127.0.0.1", () => {
      door.port = (server.address() as AddressInfo).port;
      ready();
    });
  });
  server.unref();
}

/** At start-up while setup is not finished: prints the setup link and opens the local door. */
export async function announceSetup(): Promise<void> {
  // The server restarts itself during setup (new spreadsheets). A new code would lock the admin out.
  if (door.code && checkSetupCode(door.code)) return;
  const code = issueSetupCode();
  door.code = code;
  const port = Number(process.env.PORT ?? 3000);
  const path = `/api/setup/enter?code=${code}`;
  await openLocalDoor(port);
  // On Cloud Run set HL_PUBLIC_URL to the service address so the printed link is the real one.
  const base = (process.env.HL_PUBLIC_URL ?? "").replace(/\/$/, "") || `http://localhost:${port}`;
  const lines = ["", "┌──────────────────────────────────────────────────────────────┐", "│  HOSTEL LOOP — set up                                         │", "│  Open this link to begin (it works once, until setup is done): │", "└──────────────────────────────────────────────────────────────┘", `   ${base}${path}`, ""];
  console.log(lines.join("\n"));
}
