import { describe, expect, it } from "vitest";
import { createHarness, expectError } from "../helpers/harness";
import { MemorySheetsApi } from "@/lib/server/sheets/memory-api";
import { SheetsExecutor } from "@/lib/server/sheets/executor";
import { WorkbookStore } from "@/lib/server/db/store";
import { WriterLease } from "@/lib/server/db/lease";
import { StoreWriter } from "@/lib/server/db/writer";

const entry = (cycle: string, floor: string, member: string, count: number) => ({ cycle_id: cycle, floor_id: floor, room: "101", entries: [{ entry_id: "a", member_id: member, count }] });

describe("write reliability", () => {
  it("a write applied by Google whose response was lost is confirmed, not duplicated", async () => {
    const h = await createHarness();
    h.api.failNext({ method: "batchUpdate", afterApply: true, status: 503 });
    const res = await h.run(h.actors.laundry_operator, "laundry.intake.submitRoom", entry(h.cycleId, h.floorId, "1001", 4), { operation_id: "op_lost_resp_01" });
    expect(res.status).toBe("applied");
    const replay = await h.run(h.actors.laundry_operator, "laundry.intake.submitRoom", entry(h.cycleId, h.floorId, "1001", 4), { operation_id: "op_lost_resp_01" });
    expect(replay.status).toBe("replayed");
    expect(h.api.dumpRows("wb-blr", "LaundryIntake")).toHaveLength(2); // header + one row
  });

  it("a write that failed before applying is reported as not saved and can be retried safely", async () => {
    const h = await createHarness();
    h.api.failNext({ method: "batchUpdate", status: 503 });
    await expectError(h.run(h.actors.laundry_operator, "laundry.intake.submitRoom", entry(h.cycleId, h.floorId, "1001", 4), { operation_id: "op_fail_before_1" }), "SAVE_NOT_APPLIED");
    const retry = await h.run(h.actors.laundry_operator, "laundry.intake.submitRoom", entry(h.cycleId, h.floorId, "1001", 4), { operation_id: "op_fail_before_1" });
    expect(retry.status).toBe("applied");
    expect(h.api.dumpRows("wb-blr", "LaundryIntake")).toHaveLength(2);
  });

  it("HTTP 429 from Google is retried with backoff and then succeeds", async () => {
    const h = await createHarness();
    h.api.failNext({ method: "batchUpdate", status: 429, retryAfterMs: 10 });
    const res = await h.run(h.actors.laundry_operator, "laundry.intake.submitRoom", entry(h.cycleId, h.floorId, "1002", 2));
    expect(res.status).toBe("applied");
    expect(h.runtime.exec.metrics.quota429).toBeGreaterThan(0);
  }, 20_000);

  it("a server that lost the writer lease refuses to write", async () => {
    const h = await createHarness();
    await h.runtime.lease.release();
    await expectError(h.run(h.actors.laundry_operator, "laundry.intake.submitRoom", entry(h.cycleId, h.floorId, "1001", 4)), "NOT_WRITER");
    const { store } = await h.runtime.branch("br_blr");
    expect(store.all("LaundryIntake")).toHaveLength(0);
  });
});

describe("writer lease", () => {
  it("after a pause the server takes the lease back, re-reads the sheet, and then saves", async () => {
    const api = new MemorySheetsApi();
    api.createBook("central-p", "c");
    const exec = new SheetsExecutor({ readPerMinute: 1e6, writePerMinute: 1e6 });
    const open = () => WorkbookStore.open(api, exec, "central-p", "central", { provision: true });
    const lease = (id: string) => new WriterLease(api, exec, "central-p", id, 120, 1e6, 10);
    const row = (id: string) => ({ staff_id: id, login_id: id, display_name: id });
    const [storeA, leaseA] = [await open(), lease("a")];
    await leaseA.acquire();
    const a = new StoreWriter(storeA, leaseA, { intervalMs: 1 });
    await new Promise((r) => setTimeout(r, 150)); // paused: the lease lapsed
    const [storeB, leaseB] = [await open(), lease("b")];
    expect(await leaseB.acquire()).toBe(true);
    const b = new StoreWriter(storeB, leaseB, { intervalMs: 1 });
    await b.submit((tx) => tx.insert("Staff", row("stf_b")));

    // B is alive: A must not take over.
    await expect(a.submit((tx) => tx.insert("Staff", row("stf_a")))).rejects.toMatchObject({ code: "NOT_WRITER" });
    await new Promise((r) => setTimeout(r, 150)); // B stops
    const sawB = await a.submit((tx) => {
      tx.insert("Staff", row("stf_a"));
      return !!tx.get("Staff", "stf_b");
    });
    expect(sawB).toBe(true); // A re-read B's row before writing
    expect((await open()).all("Staff").map((s) => s.staff_id).sort()).toEqual(["stf_a", "stf_b"]);
  });

  it("only one instance can hold the lease; a second waits until it expires", async () => {
    const api = new MemorySheetsApi();
    api.createBook("central-x", "c");
    const exec = new SheetsExecutor({ readPerMinute: 1e6, writePerMinute: 1e6 });
    await WorkbookStore.open(api, exec, "central-x", "central", { provision: true });
    const a = new WriterLease(api, exec, "central-x", "a", 200, 50, 20);
    const b = new WriterLease(api, exec, "central-x", "b", 200, 50, 20);
    expect(await a.acquire()).toBe(true);
    expect(await b.acquire()).toBe(false);
    expect(b.status().heldBy).toBe(a.owner);
    await new Promise((r) => setTimeout(r, 260));
    expect(a.isValid()).toBe(false); // a stopped renewing (simulated crash)
    expect(await b.acquire()).toBe(true);
  });
});

describe("schema validation", () => {
  it("refuses a workbook whose headers were changed", async () => {
    const api = new MemorySheetsApi();
    api.createBook("wb-test", "x");
    const exec = new SheetsExecutor({ readPerMinute: 1e6, writePerMinute: 1e6 });
    await WorkbookStore.open(api, exec, "wb-test", "branch", { provision: true, branchId: "br_x" });
    api.setCell("wb-test", "Parcels", 0, 1, "renamed_column");
    await expectError(WorkbookStore.open(api, exec, "wb-test", "branch", { provision: false, branchId: "br_x" }), "SHEETS_SCHEMA_MISMATCH");
  });

  it("refuses a branch workbook mapped to the wrong branch", async () => {
    const api = new MemorySheetsApi();
    api.createBook("wb-test", "x");
    const exec = new SheetsExecutor({ readPerMinute: 1e6, writePerMinute: 1e6 });
    await WorkbookStore.open(api, exec, "wb-test", "branch", { provision: true, branchId: "br_x" });
    await expectError(WorkbookStore.open(api, exec, "wb-test", "branch", { provision: true, branchId: "br_y" }), "SHEETS_BRANCH_MISMATCH");
  });

  it("writes strings literally (formula-looking input is not executed)", async () => {
    const h = await createHarness();
    await h.run(h.actors.branch_admin, "student.upsert", { member_id: "7777", display_name: "=HYPERLINK(\"x\")", status: "active" });
    const rows = h.api.dumpRows("wb-blr", "Students");
    expect(rows.some((r) => r[2] === '=HYPERLINK("x")')).toBe(true);
  });
});
