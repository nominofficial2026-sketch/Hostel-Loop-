import { beforeEach, describe, expect, it } from "vitest";
import { createHarness, expectError, type Harness } from "../helpers/harness";
import { HANDLERS } from "@/lib/server/ops/registry";
import { OPERATION_TYPES } from "@/lib/shared/validation";
import { HANDS_ON, PERMISSIONS, ROLES } from "@/lib/shared/permissions";
import { can, rolePermissions } from "@/lib/server/auth/actor";
import { decodeSession, encodeSession, newSession, INACTIVITY_MS } from "@/lib/server/auth/session";
import { hashPassword, verifyPassword } from "@/lib/server/auth/password";

let h: Harness;
beforeEach(async () => {
  h = await createHarness();
});

describe("role-based access (server-side)", () => {
  it("every role is refused every operation it lacks permission for", async () => {
    let checked = 0;
    for (const role of ROLES) {
      const actor = h.actors[role];
      for (const type of OPERATION_TYPES) {
        const handler = HANDLERS[type];
        if (can(actor, ...handler.permission)) continue;
        checked += 1;
        await expectError(h.run(actor, type, {}), "FORBIDDEN");
      }
    }
    expect(checked).toBeGreaterThan(100);
  });

  it("an auditor can change their own account and nothing else", () => {
    const auditor = h.actors.auditor;
    const allowed = OPERATION_TYPES.filter((t) => can(auditor, ...HANDLERS[t].permission));
    expect(allowed.sort()).toEqual(["device.remove", "staff.appearance", "staff.changePin", "staff.language", "staff.rename"]);
  });

  it("a gate operator cannot change branch configuration or staff", async () => {
    await expectError(h.run(h.actors.security_gate_operator, "settings.update", { values: { gate_locations: "x" } }), "FORBIDDEN");
    await expectError(h.run(h.actors.security_gate_operator, "staff.upsert", { login_id: "zzz", display_name: "Z", branch_id: "br_blr", role: "laundry_operator" }), "FORBIDDEN");
  });
});

describe("branch isolation", () => {
  it("a browser-supplied branch ID is refused for branch-scoped staff (reads and writes)", async () => {
    const mysOp = h.other.warden;
    await expectError(h.run(mysOp, "laundry.intake.submitRoom", { cycle_id: h.cycleId, floor_id: h.floorId, room: "101", entries: [{ entry_id: "a", member_id: "1001", count: 2 }] }, { branch_id: "br_blr" }), "BRANCH_FORBIDDEN");
    // Without the override the operation runs in the actor's own branch, where the BLR cycle does not exist.
    await expectError(h.run(mysOp, "laundry.intake.submitRoom", { cycle_id: h.cycleId, floor_id: h.floorId, room: "101", entries: [{ entry_id: "a", member_id: "1001", count: 2 }] }), "CYCLE_NOT_FOUND");
    const { store } = await h.runtime.branch("br_blr");
    expect(store.all("LaundryIntake")).toHaveLength(0);
  });

  it("parcels of another branch cannot be found or collected", async () => {
    const reg = await h.run(h.actors.security_gate_operator, "parcel.register", { member_id: "1001", photo_ref: `local:${"d".repeat(32)}`, gate_location: "G" });
    await expectError(h.run(h.other.security_gate_operator, "parcel.batch.create", { parcel_ids: [String(reg.result.parcel_id)], outgoing_count: 1, carrier_staff_id: h.actors.warden.staffId }), "PARCEL_NOT_FOUND");
  });

  it("the top admin keeps every permission, whatever an older stored list says", async () => {
    await h.runtime.centralWriter.submit((tx) => tx.update("RolePermissions", "central_super_admin", { permissions: "dashboard.view" }));
    expect(rolePermissions(h.runtime, "central_super_admin")).toEqual(Object.keys(PERMISSIONS).filter((p) => !(HANDS_ON as readonly string[]).includes(p)));
    await expectError(h.run(h.actors.central_super_admin, "rolePermissions.update", { role: "central_super_admin", permissions: ["dashboard.view"] }), "ALWAYS_EVERYTHING");
  });

  it("managers and laundry workers can watch but never record the work", async () => {
    const entry = { cycle_id: h.cycleId, floor_id: h.floorId, room: "101", entries: [{ entry_id: "a", member_id: "1001", count: 2 }] };
    for (const role of ["central_super_admin", "branch_admin", "hostel_supervisor", "laundry_supervisor", "laundry_operator", "parcel_room_operator"] as const) {
      await expectError(h.run(h.actors[role], "laundry.intake.submitRoom", entry), "FORBIDDEN");
      await expectError(h.run(h.actors[role], "parcel.register", { member_id: "1001", photo_ref: `local:${"f".repeat(32)}`, gate_location: "G" }), "FORBIDDEN");
    }
    const { dashboard } = await import("@/lib/server/queries");
    const { store } = await h.runtime.branch("br_blr");
    const boss = dashboard(h.runtime, store, h.actors.hostel_supervisor);
    expect(boss.laundry && boss.parcels && boss.checks?.every((c) => c.count === 0)).toBe(true);
    expect(dashboard(h.runtime, store, h.actors.laundry_operator).parcels).toBeNull();
    expect(dashboard(h.runtime, store, h.actors.parcel_room_operator).laundry).toBeNull();
  });

  it("a branch admin cannot create staff in another branch or assign central roles", async () => {
    const admin = h.actors.branch_admin;
    await expectError(h.run(admin, "staff.upsert", { login_id: "new.one", display_name: "N", branch_id: "br_mys", role: "laundry_operator", status: "active" }), "BRANCH_FORBIDDEN");
    await expectError(h.run(admin, "staff.upsert", { login_id: "new.two", display_name: "N", branch_id: "br_blr", role: "central_super_admin", status: "active" }), "FORBIDDEN");
    await expectError(h.run(admin, "staff.upsert", { login_id: "new.three", display_name: "N", branch_id: "br_blr", role: "laundry_operator", status: "active", extra_permissions: ["branch.all"] }), "FORBIDDEN");
    const ok = await h.run(admin, "staff.upsert", { login_id: "new.four", display_name: "N", branch_id: "br_blr", role: "laundry_operator", status: "active" });
    const secret = ok.result.secret as { temporary_pin: string };
    expect(secret.temporary_pin).toMatch(/^\d{6}$/);
    // The one-time PIN is never stored in the receipt.
    expect(JSON.stringify(h.api.dumpRows("test-central", "OperationReceipts"))).not.toContain(secret.temporary_pin);
  });

  it("central super admin may act in another branch", async () => {
    const res = await h.run(h.actors.central_super_admin, "floor.upsert", { label: "Central-made", sort_order: 9, status: "active" }, { branch_id: "br_mys" });
    const { store } = await h.runtime.branch("br_mys");
    expect(store.get("Floors", String(res.result.floor_id))).toBeTruthy();
  });
});

describe("sessions and passwords", () => {
  it("sessions expire after 20 minutes of inactivity and reject tampering", () => {
    const secret = "s".repeat(40);
    const s = newSession("stf_x", 1);
    const token = encodeSession(s, secret);
    expect(decodeSession(token, secret)?.sub).toBe("stf_x");
    expect(decodeSession(token, secret, Date.now() + INACTIVITY_MS + 1000)).toBeNull();
    expect(decodeSession(token.slice(0, -2) + "xx", secret)).toBeNull();
    expect(decodeSession(token, "t".repeat(40))).toBeNull();
  });

  it("scrypt hashes verify only the right password", async () => {
    const hash = await hashPassword("483917");
    expect(hash.startsWith("scrypt$")).toBe(true);
    expect(await verifyPassword("483917", hash)).toBe(true);
    expect(await verifyPassword("483918", hash)).toBe(false);
  });

  it("must-change-password staff can do nothing but change it", async () => {
    const admin = h.actors.branch_admin;
    const created = await h.run(admin, "staff.upsert", { login_id: "fresh.user", display_name: "F", branch_id: "br_blr", role: "warden", status: "active" });
    h.refreshActors();
    const { actorFromStaff } = await import("@/lib/server/auth/actor");
    const fresh = actorFromStaff(h.runtime, h.runtime.central.get("Staff", String(created.result.staff_id))!)!;
    expect(fresh.mustChangePassword).toBe(true);
    await expectError(h.run(fresh, "laundry.intake.submitRoom", { cycle_id: h.cycleId, floor_id: h.floorId, room: "1", entries: [{ entry_id: "a", member_id: "1001", count: 1 }] }), "PASSWORD_CHANGE_REQUIRED");
    const temp = (created.result.secret as { temporary_pin: string }).temporary_pin;
    await expectError(h.run(fresh, "staff.changePin", { current_pin: temp, new_pin: "123456" }), "WEAK_PIN");
    await h.run(fresh, "staff.changePin", { current_pin: temp, new_pin: "483917" });
    expect(h.runtime.central.get("Staff", fresh.staffId)!.must_change_password).toBe("false");
  });
});

describe("audit trail", () => {
  it("every applied operation leaves an audit event and a receipt", async () => {
    await h.run(h.actors.warden, "laundry.intake.submitRoom", { cycle_id: h.cycleId, floor_id: h.floorId, room: "101", entries: [{ entry_id: "a", member_id: "1001", count: 2 }] });
    await h.run(h.actors.security_gate_operator, "parcel.register", { member_id: "1001", photo_ref: `local:${"e".repeat(32)}`, gate_location: "G" });
    const { store } = await h.runtime.branch("br_blr");
    expect(store.all("OperationReceipts")).toHaveLength(2);
    expect(store.all("AuditEvents").map((a) => a.action)).toEqual(expect.arrayContaining(["laundry.intake.room_confirmed", "parcel.registered"]));
  });
});
