import { beforeEach, describe, expect, it } from "vitest";
import { createHarness, expectError, type Harness } from "../helpers/harness";
import { deviceLabel, isTrusted, trustDevice } from "@/lib/server/auth/devices";
import { cookieOptions, decodeSession, encodeSession, INACTIVITY_MS, newSession, sessionLocked, TRUSTED_MS } from "@/lib/server/auth/session";
import { WorkbookStore } from "@/lib/server/db/store";
import { SheetsExecutor } from "@/lib/server/sheets/executor";
import { MemorySheetsApi } from "@/lib/server/sheets/memory-api";

const SECRET = "x".repeat(40);
const PHONE = "Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36";
const DAY = 24 * 60 * 60 * 1000;

let h: Harness;
beforeEach(async () => {
  h = await createHarness();
});

describe("Trust this device", () => {
  it("stays signed in and unlocked for months; an ordinary sign-in still ends after 20 minutes", () => {
    const t0 = Date.now();
    const trusted = newSession("stf_1", 1, "dev_1", t0);
    const shared = newSession("stf_1", 1, "", t0);
    expect(decodeSession(encodeSession(trusted, SECRET), SECRET, t0 + 200 * DAY)?.dev).toBe("dev_1");
    expect(sessionLocked(trusted, t0 + 200 * DAY)).toBe(false);
    expect(decodeSession(encodeSession(trusted, SECRET), SECRET, t0 + TRUSTED_MS + 1)).toBeNull();
    expect(decodeSession(encodeSession(shared, SECRET), SECRET, t0 + INACTIVITY_MS + 1)).toBeNull();
    expect(cookieOptions(true, trusted).maxAge).toBe(TRUSTED_MS / 1000);
    expect(cookieOptions(true, shared).maxAge).toBe(INACTIVITY_MS / 1000);
  });

  it("a person can remove their own device but nobody else's", async () => {
    const owner = h.actors.laundry_operator;
    const id = await trustDevice(h.runtime, owner.staffId, PHONE);
    expect(isTrusted(h.runtime, id, owner.staffId)).toBe(true);
    expect(isTrusted(h.runtime, id, h.actors.warden.staffId)).toBe(false);
    await expectError(h.run(h.actors.warden, "device.remove", { device_id: id }), "NOT_FOUND");
    await h.run(owner, "device.remove", { device_id: id });
    expect(isTrusted(h.runtime, id, owner.staffId)).toBe(false);
  });

  it("a PIN reset or a suspension ends every trusted device", async () => {
    const admin = h.actors.central_super_admin;
    const a = h.actors.laundry_operator;
    const b = h.actors.warden;
    const [phoneA, phoneB] = [await trustDevice(h.runtime, a.staffId, PHONE), await trustDevice(h.runtime, b.staffId, PHONE)];
    await h.run(admin, "staff.resetPin", { staff_id: a.staffId });
    expect(isTrusted(h.runtime, phoneA, a.staffId)).toBe(false);
    expect(isTrusted(h.runtime, phoneB, b.staffId)).toBe(true);
    await h.run(admin, "staff.upsert", { staff_id: b.staffId, login_id: b.loginId, display_name: b.name, branch_id: b.branchId, role: b.role, status: "suspended" });
    expect(isTrusted(h.runtime, phoneB, b.staffId)).toBe(false);
  });

  it("names devices the way people recognise them", () => {
    expect(deviceLabel(PHONE)).toBe("Chrome on Android");
    expect(deviceLabel("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile Safari/604.1")).toBe("Safari on iPhone");
    expect(deviceLabel("")).toBe("Browser");
  });

  it("an existing central spreadsheet gains the new tab and keeps its data", async () => {
    const api = new MemorySheetsApi();
    api.createBook("central-old", "x");
    const exec = new SheetsExecutor({ readPerMinute: 1e6, writePerMinute: 1e6 });
    await WorkbookStore.open(api, exec, "central-old", "central", { provision: true });
    await api.batchUpdateValues("central-old", [{ range: "'SystemMeta'!A2:B2", values: [["schema_version", "3.1.0"]] }]);
    const store = await WorkbookStore.open(api, exec, "central-old", "central", { provision: true });
    expect(store.migratedFrom).toBe("3.1.0");
    expect(store.all("TrustedDevices")).toEqual([]);
  });
});
