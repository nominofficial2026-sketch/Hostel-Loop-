import { beforeEach, describe, expect, it } from "vitest";
import { createHarness, expectError, type Harness } from "../helpers/harness";
import { parcelStage } from "@/lib/shared/parcel-status";

let h: Harness;
let photoN = 0;
const photo = () => `local:${String(++photoN).padStart(32, "a")}`;

async function register(member: string) {
  const { result } = await h.run(h.actors.security_gate_operator, "parcel.register", { member_id: member, photo_ref: photo(), gate_location: "Security gate" });
  return String(result.parcel_id);
}

beforeEach(async () => {
  // Wide-open window so accepted parcels become ready immediately in tests.
  h = await createHarness({ settings: { parcel_transfer_cutoff: "23:59", parcel_collection_start: "00:00", parcel_collection_end: "23:59" } });
});

describe("gate registration", () => {
  it("creates one record per physical package with unique IDs, even for the same student", async () => {
    const ids = await Promise.all([register("1001"), register("1001"), register("1001"), register("1002")]);
    expect(new Set(ids).size).toBe(4);
    for (const id of ids) expect(id).toMatch(/^BLR-\d{6}-\d{3}$/);
    const { store } = await h.runtime.branch("br_blr");
    expect(store.all("Parcels").filter((p) => p.recipient_member_id === "1001")).toHaveLength(3);
    expect(store.all("ParcelCustodyEvents").filter((e) => e.event_type === "registered")).toHaveLength(4);
    for (const p of store.all("Parcels")) expect(parcelStage(p, Date.now())).toBe("at_gate");
  });

  it("blocks registration without a photo or with an unknown Member ID", async () => {
    await expectError(h.run(h.actors.security_gate_operator, "parcel.register", { member_id: "1001", photo_ref: "none-xxxxxxxx", gate_location: "G" }), "PHOTO_REQUIRED");
    await expectError(h.run(h.actors.security_gate_operator, "parcel.register", { member_id: "4040", photo_ref: photo(), gate_location: "G" }), "UNKNOWN_MEMBER");
    await expectError(h.run(h.actors.security_gate_operator, "parcel.register", { member_id: "9999", photo_ref: photo(), gate_location: "G" }), "UNKNOWN_MEMBER");
  });

  it("a registered parcel is never collectable before transfer and acceptance", async () => {
    const id = await register("1001");
    await expectError(h.run(h.actors.parcel_room_operator, "parcel.collect", { member_id: "1001", parcel_ids: [id] }), "NOT_COLLECTABLE");
  });
});

describe("gate-to-room batch", () => {
  it("refuses a batch whose physical count differs from the selected records", async () => {
    const a = await register("1001");
    const b = await register("1002");
    await expectError(h.run(h.actors.security_gate_operator, "parcel.batch.create", { parcel_ids: [a, b], outgoing_count: 3, carrier_staff_id: h.actors.warden.staffId }), "COUNT_MISMATCH");
  });

  it("keeps an inconsistent batch pending with a supervisor exception; a correct recount accepts it", async () => {
    const ids = [await register("1001"), await register("1001"), await register("1002")];
    const { result } = await h.run(h.actors.security_gate_operator, "parcel.batch.create", { parcel_ids: ids, outgoing_count: 3, carrier_staff_id: h.actors.warden.staffId });
    const batchId = String(result.batch_id);
    await h.run(h.actors.warden, "parcel.batch.carry", { batch_id: batchId, count: 3 });
    const mismatch = await h.run(h.actors.parcel_room_operator, "parcel.batch.accept", { batch_id: batchId, receiving_count: 2 });
    expect(mismatch.result.status).toBe("discrepancy");
    const { store } = await h.runtime.branch("br_blr");
    expect(store.get("ParcelBatches", batchId)!.status).toBe("discrepancy");
    expect(store.all("Exceptions").find((e) => e.record_id === batchId)!.status).toBe("open");
    for (const id of ids) expect(store.get("Parcels", id)!.status).toBe("in_transit");
    const ok = await h.run(h.actors.parcel_room_operator, "parcel.batch.accept", { batch_id: batchId, receiving_count: 3 });
    expect(ok.result.status).toBe("accepted");
    for (const id of ids) expect(parcelStage(store.get("Parcels", id)!, Date.now())).toBe("ready");
    expect(store.all("Exceptions").find((e) => e.record_id === batchId)!.status).toBe("resolved");
  });
});

describe("collection", () => {
  it("collects all ready parcels for a student in one visit and tracks each individually", async () => {
    const ids = [await register("1001"), await register("1001"), await register("1002")];
    const { result } = await h.run(h.actors.security_gate_operator, "parcel.batch.create", { parcel_ids: ids, outgoing_count: 3, carrier_staff_id: h.actors.warden.staffId });
    await h.run(h.actors.warden, "parcel.batch.carry", { batch_id: String(result.batch_id), count: 3 });
    await h.run(h.actors.parcel_room_operator, "parcel.batch.accept", { batch_id: String(result.batch_id), receiving_count: 3 });
    await expectError(h.run(h.actors.parcel_room_operator, "parcel.collect", { member_id: "1001", parcel_ids: [ids[0], ids[2]] }), "NOT_COLLECTABLE");
    const c = await h.run(h.actors.parcel_room_operator, "parcel.collect", { member_id: "1001", parcel_ids: [ids[0]] });
    expect(c.result.collected).toEqual([ids[0]]);
    const { store } = await h.runtime.branch("br_blr");
    expect(store.get("Parcels", ids[0])!.status).toBe("collected");
    expect(parcelStage(store.get("Parcels", ids[1])!, Date.now())).toBe("ready"); // not handed over → unchanged
    const events = store.all("ParcelCustodyEvents").filter((e) => e.parcel_id === ids[0]).map((e) => e.event_type);
    expect(events).toEqual(["registered", "batched", "carried", "transfer_accepted", "collected"]);
  });
});

describe("collection window rules", () => {
  it("a parcel received after the transfer cutoff waits for the next window", async () => {
    const late = await createHarness({ settings: { parcel_transfer_cutoff: "00:00", parcel_collection_start: "00:01", parcel_collection_end: "00:02" } });
    const { result } = await late.run(late.actors.security_gate_operator, "parcel.register", { member_id: "1001", photo_ref: `local:${"b".repeat(32)}`, gate_location: "G" });
    const id = String(result.parcel_id);
    const b = await late.run(late.actors.security_gate_operator, "parcel.batch.create", { parcel_ids: [id], outgoing_count: 1, carrier_staff_id: late.actors.warden.staffId });
    await late.run(late.actors.warden, "parcel.batch.carry", { batch_id: String(b.result.batch_id), count: 1 });
    await late.run(late.actors.parcel_room_operator, "parcel.batch.accept", { batch_id: String(b.result.batch_id), receiving_count: 1 });
    const { store } = await late.runtime.branch("br_blr");
    const p = store.get("Parcels", id)!;
    expect(parcelStage(p, Date.now())).toBe("awaiting_window");
    expect(Date.parse(String(p.available_from))).toBeGreaterThan(Date.now());
    await expectError(late.run(late.actors.parcel_room_operator, "parcel.collect", { member_id: "1001", parcel_ids: [id] }), "NOT_COLLECTABLE");
  });

  it("without a configured window, parcels need a supervisor release (never auto-ready)", async () => {
    const none = await createHarness();
    const { result } = await none.run(none.actors.security_gate_operator, "parcel.register", { member_id: "1001", photo_ref: `local:${"c".repeat(32)}`, gate_location: "G" });
    const id = String(result.parcel_id);
    const b = await none.run(none.actors.security_gate_operator, "parcel.batch.create", { parcel_ids: [id], outgoing_count: 1, carrier_staff_id: none.actors.warden.staffId });
    await none.run(none.actors.warden, "parcel.batch.carry", { batch_id: String(b.result.batch_id), count: 1 });
    await none.run(none.actors.parcel_room_operator, "parcel.batch.accept", { batch_id: String(b.result.batch_id), receiving_count: 1 });
    const { store } = await none.runtime.branch("br_blr");
    expect(parcelStage(store.get("Parcels", id)!, Date.now())).toBe("needs_release");
    await expectError(none.run(none.actors.parcel_room_operator, "parcel.release", { parcel_ids: [id], reason: "window not set" }), "FORBIDDEN");
    await none.run(none.actors.hostel_supervisor, "parcel.release", { parcel_ids: [id], reason: "Window not configured; released" });
    expect(parcelStage(store.get("Parcels", id)!, Date.now())).toBe("ready");
  });
});

describe("staff handover and custody", () => {
  it("records parcel room → staff → back as custody events; the staff member is informed", async () => {
    const id = await register("1003");
    const b = await h.run(h.actors.security_gate_operator, "parcel.batch.create", { parcel_ids: [id], outgoing_count: 1, carrier_staff_id: h.actors.warden.staffId });
    await h.run(h.actors.warden, "parcel.batch.carry", { batch_id: String(b.result.batch_id), count: 1 });
    await h.run(h.actors.parcel_room_operator, "parcel.batch.accept", { batch_id: String(b.result.batch_id), receiving_count: 1 });
    const guard = h.actors.security_gate_operator;
    const hov = await h.run(h.actors.parcel_room_operator, "parcel.handover.create", { parcel_ids: [id], to_staff_id: guard.staffId });
    expect(hov.result.status).toBe("accepted"); // confirmed: just inform, no accept step
    const { store } = await h.runtime.branch("br_blr");
    expect(store.all("Notifications").some((n) => n.audience === `staff:${guard.staffId}` && n.kind === "handover")).toBe(true);
    expect(store.get("Parcels", id)!.status).toBe("with_staff");
    await h.run(h.actors.parcel_room_operator, "parcel.handover.return", { parcel_ids: [id] });
    expect(store.get("Parcels", id)!.status).toBe("in_room");
    const types = store.all("ParcelCustodyEvents").filter((e) => e.parcel_id === id).map((e) => e.event_type);
    expect(types).toEqual(["registered", "batched", "carried", "transfer_accepted", "handover_completed", "returned_to_room"]);
  });

  it("gate correction of the recipient is allowed only while the parcel is at the gate", async () => {
    const id = await register("1001");
    await h.run(h.actors.security_gate_operator, "parcel.correct", { parcel_id: id, member_id: "1002", reason: "misread label" });
    const { store } = await h.runtime.branch("br_blr");
    expect(store.get("Parcels", id)!.recipient_member_id).toBe("1002");
    await h.run(h.actors.security_gate_operator, "parcel.batch.create", { parcel_ids: [id], outgoing_count: 1, carrier_staff_id: h.actors.warden.staffId });
    await expectError(h.run(h.actors.security_gate_operator, "parcel.correct", { parcel_id: id, member_id: "1003", reason: "again" }), "CUSTODY_STARTED");
  });

  it("a batch is sealed once made: later parcels wait for the next batch of the day", async () => {
    const guard = h.actors.security_gate_operator;
    const warden = h.actors.warden;
    const [a, b] = [await register("1001"), await register("1002")];
    const first = await h.run(guard, "parcel.batch.create", { parcel_ids: [a, b], outgoing_count: 2, carrier_staff_id: warden.staffId });
    const batch_id = String(first.result.batch_id);
    expect(first.result.batch_no).toBe(1);
    // The parcel room cannot receive what the warden has not taken, and only that warden can take it.
    await expectError(h.run(h.actors.parcel_room_operator, "parcel.batch.accept", { batch_id, receiving_count: 2 }), "NOT_TAKEN_YET");
    await expectError(h.run(h.actors.parcel_room_operator, "parcel.batch.carry", { batch_id, count: 2 }), "FORBIDDEN");
    expect((await h.run(warden, "parcel.batch.carry", { batch_id, count: 3 })).result.status).toBe("mismatch");
    expect((await h.run(warden, "parcel.batch.carry", { batch_id, count: 2 })).result.status).toBe("carried");
    await expectError(h.run(guard, "parcel.batch.cancel", { batch_id, reason: "changed my mind" }), "BATCH_NOT_CANCELLABLE");
    // A parcel arrives after the warden left.
    const late = await register("1003");
    await expectError(h.run(guard, "parcel.batch.create", { parcel_ids: [a, late], outgoing_count: 2, carrier_staff_id: warden.staffId }), "NOT_AT_GATE");
    const { store } = await h.runtime.branch("br_blr");
    expect(store.get("ParcelBatches", batch_id)!.parcel_ids).toBe(`${a},${b}`);
    expect(store.get("Parcels", late)!.status).toBe("at_gate");
    expect((await h.run(guard, "parcel.batch.create", { parcel_ids: [late], outgoing_count: 1, carrier_staff_id: warden.staffId })).result.batch_no).toBe(2);
    // The warden verifies the first batch in the parcel room; the second is untouched.
    expect((await h.run(warden, "parcel.batch.accept", { batch_id, receiving_count: 2 })).result.status).toBe("accepted");
    expect(store.get("Parcels", late)!.status).toBe("in_transit");
    await expectError(h.run(guard, "parcel.batch.create", { parcel_ids: [await register("1004")], outgoing_count: 1, carrier_staff_id: h.actors.parcel_room_operator.staffId }), "INVALID_CARRIER");
  });

  it("custody changes are refused when submitted as offline operations", async () => {
    const id = await register("1001");
    await expectError(h.run(h.actors.security_gate_operator, "parcel.batch.create", { parcel_ids: [id], outgoing_count: 1, carrier_staff_id: h.actors.warden.staffId }, { origin: "offline" }), "ONLINE_ONLY");
  });
});
