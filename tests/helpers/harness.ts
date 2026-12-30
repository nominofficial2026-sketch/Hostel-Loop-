import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { createRuntime, type Runtime } from "@/lib/server/runtime";
import { MemorySheetsApi } from "@/lib/server/sheets/memory-api";
import type { ServerConfig } from "@/lib/server/config";
import { actorFromStaff, type Actor } from "@/lib/server/auth/actor";
import { dispatch } from "@/lib/server/ops/dispatch";
import { DEFAULT_ROLE_PERMISSIONS, ROLES, type Role } from "@/lib/shared/permissions";
import { newId } from "@/lib/server/ids";

export function testConfig(overrides: Partial<ServerConfig> = {}): ServerConfig {
  return {
    storage: "local",
    production: false,
    sessionSecret: "test-secret-test-secret-test-secret-123",
    centralWorkbookId: "test-central",
    credentialsWorkbookId: "",
    google: null,
    installMode: "testing",
    setupOnly: false,
    driveFolderId: "",
    driveArchiveFolderId: "",
    localDataDir: path.join(os.tmpdir(), `hl-test-${randomUUID()}`),
    seedDemo: false,
    instanceId: "test",
    quota: { readPerMinute: 100000, writePerMinute: 100000 },
    refreshSeconds: 3600,
    commitIntervalMs: 2,
    simulateLatencyMs: 0,
    simulateQuota: false,
    ...overrides,
  };
}

export interface Harness {
  api: MemorySheetsApi;
  runtime: Runtime;
  actors: Record<Role, Actor>;
  other: Record<"laundry_operator" | "branch_admin" | "security_gate_operator", Actor>;
  floorId: string;
  floor2Id: string;
  cycleId: string;
  run: (actor: Actor, type: string, payload: unknown, extra?: { operation_id?: string; origin?: "online" | "offline"; branch_id?: string }) => Promise<{ status: string; result: Record<string, unknown> & { [k: string]: unknown } }>;
  refreshActors: () => void;
  setSettings: (values: Record<string, string>) => Promise<void>;
}

/** A complete runtime over the in-memory Sheets fake: two branches, one staff per role. */
export async function createHarness(opts: { settings?: Record<string, string> } = {}): Promise<Harness> {
  const api = new MemorySheetsApi();
  api.createBook("test-central", "central");
  api.createBook("local-credentials", "credentials");
  api.createBook("wb-blr", "blr");
  api.createBook("wb-mys", "mys");
  const runtime = await createRuntime({ api, config: testConfig() });
  const now = new Date().toISOString();
  const ids: Record<string, string> = {};
  const otherIds: Record<string, string> = {};
  await runtime.centralWriter.submit((tx) => {
    tx.insert("Branches", { branch_id: "br_blr", branch_code: "BLR", branch_name: "Test Bangalore", timezone: "Asia/Kolkata", workbook_id: "wb-blr", status: "active", created_at: now });
    tx.insert("Branches", { branch_id: "br_mys", branch_code: "MYS", branch_name: "Test Mysore", timezone: "Asia/Kolkata", workbook_id: "wb-mys", status: "active", created_at: now });
    for (const role of ROLES) {
      tx.insert("RolePermissions", { role, permissions: DEFAULT_ROLE_PERMISSIONS[role].join(","), updated_at: now });
      ids[role] = newId("stf");
      tx.insert("Staff", { staff_id: ids[role], login_id: `t.${role}`, display_name: `T ${role}`, branch_id: "br_blr", role, status: "active", auth_version: 1, must_change_password: "false", preferred_language: "en" });
    }
    for (const role of ["laundry_operator", "branch_admin", "security_gate_operator"] as const) {
      otherIds[role] = newId("stf");
      tx.insert("Staff", { staff_id: otherIds[role], login_id: `m.${role}`, display_name: `M ${role}`, branch_id: "br_mys", role, status: "active", auth_version: 1, must_change_password: "false", preferred_language: "en" });
    }
    for (const [k, v] of Object.entries(opts.settings ?? {})) tx.insert("BranchSettings", { setting_id: `br_blr:${k}`, branch_id: "br_blr", setting_key: k, setting_value: v, updated_at: now });
  });
  const blr = await runtime.branch("br_blr");
  const mys = await runtime.branch("br_mys");
  const floorId = newId("flr");
  const floor2Id = newId("flr");
  const cycleId = newId("cyc");
  await blr.writer.submit((tx) => {
    tx.insert("Floors", { floor_id: floorId, label: "F1", sort_order: 1, status: "active" });
    tx.insert("Floors", { floor_id: floor2Id, label: "F2", sort_order: 2, status: "active" });
    for (let i = 1; i <= 30; i += 1) tx.insert("Students", { student_id: newId("stu"), member_id: String(1000 + i), display_name: `Student ${i}`, room: "101", status: "active" });
    tx.insert("Students", { student_id: newId("stu"), member_id: "9999", display_name: "Inactive", status: "inactive" });
    tx.insert("LaundryCycles", { cycle_id: cycleId, label: "C1", collection_date: "2026-12-26", status: "open", opened_at: now });
  });
  await mys.writer.submit((tx) => {
    tx.insert("Floors", { floor_id: newId("flr"), label: "M1", sort_order: 1, status: "active" });
    tx.insert("Students", { student_id: newId("stu"), member_id: "5001", display_name: "Mysore student", status: "active" });
  });

  const h = {
    api,
    runtime,
    floorId,
    floor2Id,
    cycleId,
    actors: {} as Record<Role, Actor>,
    other: {} as Harness["other"],
    refreshActors() {
      for (const role of ROLES) h.actors[role] = actorFromStaff(runtime, runtime.central.get("Staff", ids[role])!)!;
      for (const role of Object.keys(otherIds) as Array<keyof Harness["other"]>) h.other[role] = actorFromStaff(runtime, runtime.central.get("Staff", otherIds[role])!)!;
    },
    async run(actor: Actor, type: string, payload: unknown, extra: { operation_id?: string; origin?: "online" | "offline"; branch_id?: string } = {}) {
      const out = await dispatch(runtime, actor, { operation_id: extra.operation_id ?? `op_${randomUUID()}`, type, payload, origin: extra.origin, branch_id: extra.branch_id });
      return out as { status: string; result: Record<string, unknown> };
    },
    async setSettings(values: Record<string, string>) {
      await h.run(h.actors.branch_admin, "settings.update", { values });
    },
  } as Harness;
  h.refreshActors();
  return h;
}

export async function expectError(p: Promise<unknown>, code: string): Promise<void> {
  try {
    await p;
  } catch (e) {
    const actual = (e as { code?: string }).code;
    if (actual !== code) throw new Error(`Expected error ${code}, got ${actual}: ${(e as Error).message}`);
    return;
  }
  throw new Error(`Expected error ${code}, but the call succeeded`);
}
