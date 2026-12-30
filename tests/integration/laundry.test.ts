import { beforeEach, describe, expect, it } from "vitest";
import { createHarness, expectError, type Harness } from "../helpers/harness";

let h: Harness;
const room = (entries: Array<[string, number]>, extra: Partial<{ cycle_id: string; room: string; floor_id: string }> = {}) => ({
  cycle_id: h.cycleId,
  floor_id: h.floorId,
  room: "101",
  entries: entries.map(([member_id, count], i) => ({ entry_id: `e${i}`, member_id, count })),
  ...extra,
});

beforeEach(async () => {
  h = await createHarness();
});

describe("laundry intake", () => {
  it("records valid entries, keeps invalid ones pending and writes a room session", async () => {
    const op = h.actors.laundry_operator;
    const { result } = await h.run(op, "laundry.intake.submitRoom", room([["1001", 5], ["1002", 3], ["4444", 2], ["1003", 0], ["bad id!", 2], ["9999", 1]]));
    expect((result.accepted as unknown[]).length).toBe(2);
    const pending = result.pending as Array<{ code: string }>;
    expect(pending.map((p) => p.code).sort()).toEqual(["INVALID_COUNT", "INVALID_MEMBER_ID", "UNKNOWN_MEMBER", "UNKNOWN_MEMBER"].sort());
    expect(result.total).toBe(8);
    const { store } = await h.runtime.branch("br_blr");
    expect(store.all("LaundryIntake")).toHaveLength(2);
    expect(store.all("LaundryRoomSessions")).toHaveLength(1);
    expect(store.all("AuditEvents").some((a) => a.action === "laundry.intake.room_confirmed")).toBe(true);
    // Persisted to the (fake) spreadsheet, not just memory
    expect(h.api.dumpRows("wb-blr", "LaundryIntake")).toHaveLength(3);
  });

  it("asks for a correction instead of adding a duplicate Member ID in the same cycle", async () => {
    const op = h.actors.laundry_operator;
    await h.run(op, "laundry.intake.submitRoom", room([["1001", 5]]));
    const { result } = await h.run(op, "laundry.intake.submitRoom", room([["1001", 6]]));
    const pending = result.pending as Array<{ code: string; existing_count: number; intake_id: string }>;
    expect(pending[0].code).toBe("DUPLICATE_IN_CYCLE");
    expect(pending[0].existing_count).toBe(5);
    const { store } = await h.runtime.branch("br_blr");
    expect(store.all("LaundryIntake")).toHaveLength(1);
  });

  it("rejects the same Member ID twice inside one room batch", async () => {
    const { result } = await h.run(h.actors.laundry_operator, "laundry.intake.submitRoom", room([["1001", 5], ["1001", 2]]));
    expect((result.pending as Array<{ code: string }>)[0].code).toBe("DUPLICATE_IN_BATCH");
  });

  it("corrections preserve the original value and are limited to the author and the window", async () => {
    const op = h.actors.laundry_operator;
    const { result } = await h.run(op, "laundry.intake.submitRoom", room([["1001", 5]]));
    const intakeId = (result.accepted as Array<{ intake_id: string }>)[0].intake_id;
    await expectError(h.run(h.actors.warden, "laundry.intake.correct", { intake_id: intakeId, count: 6, reason: "recount" }), "NOT_YOUR_ENTRY");
    await h.run(op, "laundry.intake.correct", { intake_id: intakeId, count: 6, reason: "recounted bag" });
    const { store } = await h.runtime.branch("br_blr");
    expect(store.get("LaundryIntake", intakeId)!.count).toBe(6);
    const cor = store.all("Corrections").find((c) => c.record_id === intakeId)!;
    expect([cor.original_value, cor.corrected_value]).toEqual(["5", "6"]);
    // Simulate the 15-minute window passing
    const handle = await h.runtime.branch("br_blr");
    await handle.writer.submit((tx) => tx.update("LaundryIntake", intakeId, { recorded_at: new Date(Date.now() - 16 * 60000).toISOString() }));
    await expectError(h.run(op, "laundry.intake.correct", { intake_id: intakeId, count: 7, reason: "late" }), "CORRECTION_WINDOW_CLOSED");
    // Confirmed simple rule: a supervisor can still fix it later, with a reason; history is kept.
    await h.run(h.actors.laundry_supervisor, "laundry.intake.correct", { intake_id: intakeId, count: 7, reason: "Supervisor recount" });
    expect(store.get("LaundryIntake", intakeId)!.count).toBe(7);
    expect(store.all("Corrections").filter((c) => c.record_id === intakeId)).toHaveLength(2);
  });

  it("can correct a Member ID within the window", async () => {
    const op = h.actors.laundry_operator;
    const { result } = await h.run(op, "laundry.intake.submitRoom", room([["1001", 4]]));
    const intakeId = (result.accepted as Array<{ intake_id: string }>)[0].intake_id;
    await h.run(op, "laundry.intake.correct", { intake_id: intakeId, member_id: "1004", reason: "wrong id typed" });
    const { store } = await h.runtime.branch("br_blr");
    expect(store.get("LaundryIntake", intakeId)!.member_id).toBe("1004");
  });
});

describe("laundry return", () => {
  it("accepts only exact matches; lower and higher are blocked and stay outstanding", async () => {
    await h.run(h.actors.laundry_operator, "laundry.intake.submitRoom", room([["1001", 5], ["1002", 3], ["1003", 2]]));
    const { result } = await h.run(h.actors.laundry_operator, "laundry.return.submitRoom", room([["1001", 5], ["1002", 2], ["1003", 4], ["1005", 1]]));
    expect((result.accepted as unknown[]).length).toBe(1);
    const codes = (result.pending as Array<{ member_id: string; code: string }>).map((p) => `${p.member_id}:${p.code}`).sort();
    expect(codes).toEqual(["1002:RETURN_LOWER", "1003:RETURN_HIGHER", "1005:NO_INTAKE"]);
    const { store } = await h.runtime.branch("br_blr");
    expect(store.all("LaundryReturns")).toHaveLength(1);
  });

  it("a cycle closes only when every student matches exactly", async () => {
    const sup = h.actors.laundry_supervisor;
    await h.run(h.actors.laundry_operator, "laundry.intake.submitRoom", room([["1001", 5], ["1002", 3]]));
    await h.run(h.actors.laundry_operator, "laundry.return.submitRoom", room([["1001", 5]]));
    await expectError(h.run(sup, "laundry.cycle.close", { cycle_id: h.cycleId }), "CYCLE_OUTSTANDING");
    await h.run(h.actors.laundry_operator, "laundry.return.submitRoom", room([["1002", 3]]));
    const { result } = await h.run(sup, "laundry.cycle.close", { cycle_id: h.cycleId });
    expect(result.status).toBe("closed");
    await expectError(h.run(h.actors.laundry_operator, "laundry.intake.submitRoom", room([["1004", 1]])), "CYCLE_CLOSED");
  });

  it("a recorded return cannot be duplicated and blocks intake corrections", async () => {
    const { result } = await h.run(h.actors.laundry_operator, "laundry.intake.submitRoom", room([["1001", 5]]));
    const intakeId = (result.accepted as Array<{ intake_id: string }>)[0].intake_id;
    await h.run(h.actors.laundry_operator, "laundry.return.submitRoom", room([["1001", 5]]));
    const again = await h.run(h.actors.laundry_operator, "laundry.return.submitRoom", room([["1001", 5]]));
    expect((again.result.pending as Array<{ code: string }>)[0].code).toBe("ALREADY_RETURNED");
    await expectError(h.run(h.actors.laundry_operator, "laundry.intake.correct", { intake_id: intakeId, count: 4, reason: "x x x" }), "RETURN_EXISTS");
  });

  it("a persistent mismatch is informed as a lost-clothes report; the student is settled, the cycle can close", async () => {
    await h.run(h.actors.laundry_operator, "laundry.intake.submitRoom", room([["1001", 5], ["1002", 3]]));
    await h.run(h.actors.laundry_operator, "laundry.return.submitRoom", room([["1002", 3]]));
    await expectError(h.run(h.actors.laundry_operator, "laundry.lost.report", { cycle_id: h.cycleId, floor_id: h.floorId, room: "101", member_id: "1002", returned_count: 3 }), "ALREADY_RETURNED");
    await expectError(h.run(h.actors.laundry_operator, "laundry.lost.report", { cycle_id: h.cycleId, floor_id: h.floorId, room: "101", member_id: "1001", returned_count: 5 }), "COUNT_MATCHES");
    const { result } = await h.run(h.actors.laundry_operator, "laundry.lost.report", { cycle_id: h.cycleId, floor_id: h.floorId, room: "101", member_id: "1001", returned_count: 3 });
    expect(result.difference).toBe(-2);
    const { store } = await h.runtime.branch("br_blr");
    const report = store.get("LostClothesReports", String(result.report_id))!;
    expect([report.kind, report.status, report.intake_count, report.returned_count]).toEqual(["missing", "open", 5, 3]);
    expect(Date.parse(String(report.expires_at)) - Date.now()).toBeGreaterThan(29 * 86400000);
    expect(store.all("LaundryReturns").find((r) => r.member_id === "1001")!.returned_count).toBe(3);
    await h.run(h.actors.laundry_supervisor, "laundry.cycle.close", { cycle_id: h.cycleId });
  });

  it("lost clothes can be marked found by the person counting, and expire after 30 days", async () => {
    await h.run(h.actors.laundry_operator, "laundry.intake.submitRoom", room([["1001", 5], ["1002", 4]]));
    const a = await h.run(h.actors.laundry_operator, "laundry.lost.report", { cycle_id: h.cycleId, floor_id: h.floorId, room: "101", member_id: "1001", returned_count: 4 });
    const b = await h.run(h.actors.warden, "laundry.lost.report", { cycle_id: h.cycleId, floor_id: h.floorId, room: "101", member_id: "1002", returned_count: 6 });
    expect(b.result.difference).toBe(2);
    await h.run(h.actors.warden, "laundry.lost.resolve", { report_id: String(a.result.report_id), note: "Student took it from the lost room" });
    const { runHousekeeping } = await import("@/lib/server/scheduler");
    const out = await runHousekeeping(h.runtime, Date.now() + 31 * 86400000);
    expect(out.expired).toBe(1);
    const { store } = await h.runtime.branch("br_blr");
    expect(store.get("LostClothesReports", String(a.result.report_id))!.status).toBe("found");
    expect(store.get("LostClothesReports", String(b.result.report_id))!.status).toBe("expired");
  });
});

describe("idempotency and offline conflicts", () => {
  it("replaying the same operation never creates duplicate records", async () => {
    const op = h.actors.laundry_operator;
    const payload = room([["1001", 5], ["1002", 2]]);
    const first = await h.run(op, "laundry.intake.submitRoom", payload, { operation_id: "op_fixed_000001" });
    const [a, b] = await Promise.all([
      h.run(op, "laundry.intake.submitRoom", payload, { operation_id: "op_fixed_000001" }),
      h.run(op, "laundry.intake.submitRoom", payload, { operation_id: "op_fixed_000001" }),
    ]);
    expect(first.status).toBe("applied");
    expect([a.status, b.status]).toEqual(["replayed", "replayed"]);
    const { store } = await h.runtime.branch("br_blr");
    expect(store.all("LaundryIntake")).toHaveLength(2);
    await expectError(h.run(op, "laundry.intake.submitRoom", room([["1003", 1]]), { operation_id: "op_fixed_000001" }), "IDEMPOTENCY_CONFLICT");
  });

  it("concurrent submissions from different workers cannot both record the same student", async () => {
    const results = await Promise.all(
      Array.from({ length: 8 }, (_, i) => h.run(h.actors.laundry_operator, "laundry.intake.submitRoom", room([["1001", i + 1]]))),
    );
    const accepted = results.filter((r) => (r.result.accepted as unknown[]).length === 1);
    expect(accepted).toHaveLength(1);
    const { store } = await h.runtime.branch("br_blr");
    expect(store.all("LaundryIntake").filter((i) => i.member_id === "1001")).toHaveLength(1);
  });

  it("an offline entry that disagrees with the server preserves both versions for the supervisor", async () => {
    await h.run(h.actors.laundry_operator, "laundry.intake.submitRoom", room([["1001", 5]]));
    const off = await h.run(h.actors.laundry_operator, "laundry.intake.submitRoom", room([["1001", 7]]), { origin: "offline" });
    expect(off.status).toBe("conflict");
    const { store } = await h.runtime.branch("br_blr");
    const conflict = store.all("SyncConflicts")[0];
    expect(JSON.parse(String(conflict.server_value_json)).count).toBe(5);
    expect(JSON.parse(String(conflict.client_value_json)).count).toBe(7);
    await expectError(h.run(h.actors.laundry_supervisor, "laundry.cycle.close", { cycle_id: h.cycleId }), "CYCLE_HAS_CONFLICTS");
    await expectError(h.run(h.actors.laundry_operator, "conflict.resolve", { conflict_id: conflict.conflict_id, resolution: "apply_client", verification_note: "checked bag" }), "FORBIDDEN");
    await h.run(h.actors.hostel_supervisor, "conflict.resolve", { conflict_id: conflict.conflict_id, resolution: "apply_client", verification_note: "Physically recounted: 7" });
    const intake = store.all("LaundryIntake").find((i) => i.member_id === "1001")!;
    expect(intake.count).toBe(7);
    expect(store.all("Corrections").some((c) => c.original_value === "5" && c.corrected_value === "7")).toBe(true);
  });

  it("an identical offline replay of an already-recorded entry is not a conflict", async () => {
    await h.run(h.actors.laundry_operator, "laundry.intake.submitRoom", room([["1001", 5]]));
    const off = await h.run(h.actors.laundry_operator, "laundry.intake.submitRoom", room([["1001", 5]]), { origin: "offline" });
    expect(off.status).toBe("applied");
    const { store } = await h.runtime.branch("br_blr");
    expect(store.all("LaundryIntake")).toHaveLength(1);
  });
});
