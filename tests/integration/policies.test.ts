import { describe, expect, it } from "vitest";
import { createHarness, expectError } from "../helpers/harness";
import { parcelStage } from "@/lib/shared/parcel-status";
import { pinProblems, temporaryPin, hashPassword } from "@/lib/server/auth/password";
import { checkPin, MAX_PIN_FAILURES } from "@/lib/server/auth/pin-check";
import { isLocked } from "@/lib/server/auth/actor";
import { newSession, sessionLocked, LOCK_MS } from "@/lib/server/auth/session";
import { runHousekeeping } from "@/lib/server/scheduler";
import { MemorySheetsApi } from "@/lib/server/sheets/memory-api";
import { SheetsExecutor } from "@/lib/server/sheets/executor";
import { WorkbookStore } from "@/lib/server/db/store";
import { tabRange } from "@/lib/server/sheets/api";

/** Policies confirmed in the requirements survey (rounds 4–7). */
const wide = { parcel_transfer_cutoff: "23:59", parcel_collection_start: "00:00", parcel_collection_end: "23:59" };
let n = 0;
const photo = () => `local:${String(++n).padStart(32, "c")}`;
const meta = { ip: "1.2.3.4", device: "test", purpose: "sign-in" as const };

describe("strict PIN policy", () => {
  it("rejects weak PINs and accepts ordinary ones", () => {
    for (const weak of ["123456", "654321", "000000", "121212", "123123", "123321", "112211", "199801", "202534", "12345", "abcdef", "1234567"]) {
      expect(pinProblems(weak).length, weak).toBeGreaterThan(0);
    }
    expect(pinProblems("483917")).toEqual([]);
    expect(pinProblems("771093", { loginId: "staff771093" }).length).toBeGreaterThan(0);
    for (let i = 0; i < 50; i += 1) expect(pinProblems(temporaryPin())).toEqual([]);
  });
});

describe("PIN sign-in, admin-only lockout and reset", () => {
  it("locks after 5 wrong PINs until an admin unlocks it, and alerts branch admins", async () => {
    const h = await createHarness();
    const op = h.actors.laundry_operator;
    const hash = await hashPassword("483917");
    await h.runtime.credentialsWriter.submit((tx) => tx.insert("StaffCredentials", { staff_id: op.staffId, password_hash: hash, updated_at: "" }));
    const staff = () => h.runtime.central.get("Staff", op.staffId)!;
    expect((await checkPin(h.runtime, staff(), "483917", meta)).staff_id).toBe(op.staffId);
    for (let i = 1; i < MAX_PIN_FAILURES; i += 1) await expectError(checkPin(h.runtime, staff(), "111222", meta), "INVALID_CREDENTIALS");
    await expectError(checkPin(h.runtime, staff(), "111222", meta), "ACCOUNT_LOCKED");
    expect(isLocked(staff())).toBe(true);
    await expectError(checkPin(h.runtime, staff(), "483917", meta), "ACCOUNT_LOCKED");
    await new Promise((r) => setTimeout(r, 50));
    const { store } = await h.runtime.branch("br_blr");
    expect(store.all("Notifications").some((x) => x.kind === "account_locked" && x.audience === "staff.manage")).toBe(true);
    await expectError(h.run(h.actors.hostel_supervisor, "staff.unlock", { staff_id: op.staffId }), "FORBIDDEN");
    await h.run(h.actors.branch_admin, "staff.unlock", { staff_id: op.staffId });
    expect((await checkPin(h.runtime, staff(), "483917", meta)).staff_id).toBe(op.staffId);
  });

  it("only admins can reset a PIN; the temporary PIN must be changed", async () => {
    const h = await createHarness();
    await expectError(h.run(h.actors.hostel_supervisor, "staff.resetPin", { staff_id: h.actors.laundry_operator.staffId }), "FORBIDDEN");
    const r = await h.run(h.actors.branch_admin, "staff.resetPin", { staff_id: h.actors.laundry_operator.staffId });
    expect((r.result.secret as { temporary_pin: string }).temporary_pin).toMatch(/^\d{6}$/);
    expect(h.runtime.central.get("Staff", h.actors.laundry_operator.staffId)!.must_change_password).toBe("true");
  });

  it("a session locks after 2 minutes without activity", () => {
    const s = newSession("stf_x", 1);
    expect(sessionLocked(s, s.act + LOCK_MS - 1000)).toBe(false);
    expect(sessionLocked(s, s.act + LOCK_MS + 1000)).toBe(true);
  });
});

describe("unidentified parcels and photo retention", () => {
  it("an unidentified parcel is never collectable until a supervisor assigns the Member ID", async () => {
    const h = await createHarness({ settings: wide });
    await expectError(h.run(h.actors.security_gate_operator, "parcel.register", { unidentified: true, label_text: "", photo_ref: photo(), gate_location: "G" }), "VALIDATION_ERROR");
    const { result } = await h.run(h.actors.security_gate_operator, "parcel.register", { unidentified: true, label_text: "R. Kumar", photo_ref: photo(), gate_location: "G" });
    const id = String(result.parcel_id);
    const b = await h.run(h.actors.security_gate_operator, "parcel.batch.create", { parcel_ids: [id], outgoing_count: 1, carrier_staff_id: h.actors.warden.staffId });
    await h.run(h.actors.warden, "parcel.batch.carry", { batch_id: String(b.result.batch_id), count: 1 });
    await h.run(h.actors.parcel_room_operator, "parcel.batch.accept", { batch_id: String(b.result.batch_id), receiving_count: 1 });
    const { store } = await h.runtime.branch("br_blr");
    expect(parcelStage(store.get("Parcels", id)!, Date.now())).toBe("unidentified");
    await expectError(h.run(h.actors.parcel_room_operator, "parcel.assign", { parcel_id: id, member_id: "1004", note: "checked" }), "FORBIDDEN");
    await h.run(h.actors.hostel_supervisor, "parcel.assign", { parcel_id: id, member_id: "1004", note: "Matched with hostel register" });
    expect(parcelStage(store.get("Parcels", id)!, Date.now())).toBe("ready");
    expect(store.all("ParcelCustodyEvents").filter((e) => e.parcel_id === id).map((e) => e.event_type)).toContain("recipient_assigned");
  });

  it("photos are deleted 90 days after collection unless a dispute hold exists", async () => {
    const h = await createHarness({ settings: wide });
    const ids: string[] = [];
    for (let i = 0; i < 2; i += 1) ids.push(String((await h.run(h.actors.security_gate_operator, "parcel.register", { member_id: "1001", photo_ref: photo(), gate_location: "G" })).result.parcel_id));
    const b = await h.run(h.actors.security_gate_operator, "parcel.batch.create", { parcel_ids: ids, outgoing_count: 2, carrier_staff_id: h.actors.warden.staffId });
    await h.run(h.actors.warden, "parcel.batch.carry", { batch_id: String(b.result.batch_id), count: 2 });
    await h.run(h.actors.parcel_room_operator, "parcel.batch.accept", { batch_id: String(b.result.batch_id), receiving_count: 2 });
    await h.run(h.actors.parcel_room_operator, "parcel.collect", { member_id: "1001", parcel_ids: ids });
    await h.run(h.actors.hostel_supervisor, "parcel.photo.hold", { parcel_id: ids[1], hold: true, reason: "Student disputes contents" });
    expect((await runHousekeeping(h.runtime, Date.now() + 30 * 86400000)).purged).toBe(0);
    // Drive refuses the first time: the address must be kept, or the photo would stay there forever.
    const remove = h.runtime.photos.remove.bind(h.runtime.photos);
    h.runtime.photos.remove = async () => false;
    expect((await runHousekeeping(h.runtime, Date.now() + 91 * 86400000)).purged).toBe(0);
    expect((await h.runtime.branch("br_blr")).store.get("Parcels", ids[0])!.photo_ref).not.toBe("");
    h.runtime.photos.remove = remove;
    expect((await runHousekeeping(h.runtime, Date.now() + 91 * 86400000)).purged).toBe(1);
    const { store } = await h.runtime.branch("br_blr");
    expect(store.get("Parcels", ids[0])!.photo_ref).toBe("");
    expect(store.get("Parcels", ids[0])!.photo_purged_at).not.toBe("");
    expect(store.get("Parcels", ids[1])!.photo_ref).not.toBe("");
  });
});

describe("schema migration 3.0.0 → today", () => {
  it("adds the new tab and appends new columns without moving existing data", async () => {
    const api = new MemorySheetsApi();
    api.createBook("wb-migrate", "x");
    const exec = new SheetsExecutor({ readPerMinute: 1e6, writePerMinute: 1e6 });
    const fresh = await WorkbookStore.open(api, exec, "wb-migrate", "branch", { provision: true, branchId: "br_x" });
    const cols = fresh.def("Parcels").columns;
    const old = cols.slice(0, cols.length - 3);
    await api.batchUpdateValues("wb-migrate", [
      { range: tabRange("Parcels", "A1"), values: [[...old, "", "", ""], [...old.map((c) => (c === "parcel_id" ? "BLR-000000-001" : "")), "", "", ""]] },
      { range: tabRange("SystemMeta", "A2:B2"), values: [["schema_version", "3.0.0"]] },
    ]);
    await expectError(WorkbookStore.open(api, exec, "wb-migrate", "branch", { provision: false, branchId: "br_x" }), "SHEETS_MIGRATION_REQUIRED");
    const migrated = await WorkbookStore.open(api, exec, "wb-migrate", "branch", { provision: true, branchId: "br_x" });
    expect(migrated.migratedFrom).toBe("3.0.0");
    expect(api.dumpRows("wb-migrate", "Parcels")[0].slice(-3)).toEqual(["label_text", "photo_hold", "photo_purged_at"]);
    expect(migrated.get("Parcels", "BLR-000000-001")).toBeTruthy();
  });
});

describe("photo needed (camera failed at the gate)", () => {
  it("registers without a photo but blocks hand-over until a photo is added", async () => {
    const h = await createHarness({ settings: wide });
    await expectError(h.run(h.actors.security_gate_operator, "parcel.register", { member_id: "1001", gate_location: "G" }), "VALIDATION_ERROR");
    const { result } = await h.run(h.actors.security_gate_operator, "parcel.register", { member_id: "1001", photo_missing: true, gate_location: "G" });
    const id = String(result.parcel_id);
    const b = await h.run(h.actors.security_gate_operator, "parcel.batch.create", { parcel_ids: [id], outgoing_count: 1, carrier_staff_id: h.actors.warden.staffId });
    await h.run(h.actors.warden, "parcel.batch.carry", { batch_id: String(b.result.batch_id), count: 1 });
    await h.run(h.actors.parcel_room_operator, "parcel.batch.accept", { batch_id: String(b.result.batch_id), receiving_count: 1 });
    const { store } = await h.runtime.branch("br_blr");
    expect(parcelStage(store.get("Parcels", id)!, Date.now())).toBe("photo_needed");
    await expectError(h.run(h.actors.parcel_room_operator, "parcel.collect", { member_id: "1001", parcel_ids: [id] }), "NOT_COLLECTABLE");
    await h.run(h.actors.parcel_room_operator, "parcel.photo.add", { parcel_id: id, photo_ref: photo() });
    expect(parcelStage(store.get("Parcels", id)!, Date.now())).toBe("ready");
    await h.run(h.actors.parcel_room_operator, "parcel.collect", { member_id: "1001", parcel_ids: [id] });
  });
});
