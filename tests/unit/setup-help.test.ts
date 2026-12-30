import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { readKeyFile, suggestBranchCode, suggestStaffId } from "@/lib/client/google-key";
import { readInstall, resetInstallCacheForTests } from "@/lib/server/install";
import { announceSetup, plainGoogleError } from "@/lib/server/setup";

const uri = "http://localhost:3000/api/setup/google/callback";
const web = { client_id: "1-a.apps.googleusercontent.com", client_secret: "secret", redirect_uris: [uri] };

describe("the key file from Google", () => {
  it("is read when it is complete and has this app's address", () => {
    expect(readKeyFile(JSON.stringify({ web }), uri)).toEqual({ ok: true, client_id: web.client_id, client_secret: "secret" });
  });
  it.each([
    ["not json", /not the key file/],
    ["null", /not the key file/],
    [JSON.stringify({ hello: 1 }), /not the key file/],
    [JSON.stringify({ installed: web }), /wrong kind/],
    [JSON.stringify({ type: "service_account" }), /wrong kind/],
    [JSON.stringify({ web: { ...web, client_secret: undefined } }), /not complete/],
    [JSON.stringify({ web: { ...web, redirect_uris: [`${uri}/`] } }), /address was not pasted/],
  ])("explains what is wrong with %s", (text, problem) => {
    const r = readKeyFile(text, uri);
    expect(r.ok === false && r.problem).toMatch(problem);
  });
});

describe("suggestions while setting up", () => {
  it("are valid or empty, never something the server refuses", () => {
    expect([suggestStaffId("Priya S."), suggestStaffId("ರಾಮ"), suggestStaffId("Al")]).toEqual(["priya.s", "", ""]);
    expect([suggestBranchCode("Bangalore Hostel"), suggestBranchCode("ಬೆಂಗಳೂರು")]).toEqual(["BAN", ""]);
  });
});

describe("Google's errors in plain words", () => {
  it.each([
    ["Google Sheets API has not been used in project 1 before or it is disabled", "SHEETS_OFF"],
    ["Google Drive API has not been used in project 1 before or it is disabled", "DRIVE_OFF"],
    ["invalid_client", "BAD_KEY"],
    ["invalid_grant", "SIGN_IN_AGAIN"],
    ["getaddrinfo ENOTFOUND oauth2.googleapis.com", "NO_INTERNET"],
    ["something new", "GOOGLE_ERROR"],
  ])("%s", (message, code) => {
    expect(plainGoogleError(new Error(message)).code).toBe(code);
  });
});

it("a restart during setup keeps the same setup code, so the administrator is not locked out", async () => {
  vi.stubEnv("HL_CONFIG_DIR", path.join(os.tmpdir(), `hl-setup-${randomUUID()}`));
  vi.stubEnv("HL_PUBLIC_URL", "https://example.org"); // no local door in a test
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  resetInstallCacheForTests();
  await announceSetup();
  const code = readInstall().setupCodeHash;
  expect(code).toBeTruthy();
  await announceSetup();
  expect(readInstall().setupCodeHash).toBe(code);
  vi.unstubAllEnvs();
  resetInstallCacheForTests();
});
