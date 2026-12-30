import "server-only";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { DEFAULT_ROLE_PERMISSIONS, ROLES, type Role } from "@/lib/shared/permissions";
import { localDateKey } from "@/lib/shared/time";
import { hashPassword, temporaryPin } from "./auth/password";
import { newId } from "./ids";
import { SCHEMA_VERSION } from "./sheets/schema";
import type { Runtime } from "./runtime";

/**
 * LOCAL DEVELOPMENT ONLY. Seeds clearly synthetic data so the app can be exercised without
 * Google credentials: one branch, demo floors, "Demo Student NNNN" records with 9xxxxx Member
 * IDs and one staff account per role. Nothing here describes real Gurukul buildings, rooms,
 * staff or students. Demo sign-in details are written to .data/DEMO-CREDENTIALS.txt
 * (git-ignored); they are never printed to logs.
 */
export async function seedDemoData(runtime: Runtime): Promise<void> {
  if (runtime.central.count("Branches") > 0) return;
  for (let i = 0; i < 20 && !runtime.lease.isValid(); i += 1) {
    await runtime.lease.acquire();
    if (!runtime.lease.isValid()) await new Promise((r) => setTimeout(r, 250));
  }
  const now = new Date().toISOString();
  const branchId = "br_blr";
  const tz = "Asia/Kolkata";

  const staff: Array<{ id: string; login: string; name: string; role: Role; pin: string }> = ROLES.map((role) => ({
    id: newId("stf"),
    login: `demo.${role.replace(/_/g, "-")}`,
    name: `Demo ${role.split("_").map((w) => w[0].toUpperCase() + w.slice(1)).join(" ")}`,
    role,
    pin: temporaryPin(),
  }));
  const hashes = await Promise.all(staff.map((s) => hashPassword(s.pin)));

  await runtime.credentialsWriter.submit((tx) => {
    staff.forEach((s, i) => tx.insert("StaffCredentials", { staff_id: s.id, password_hash: hashes[i], updated_at: now }));
  });

  await runtime.centralWriter.submit((tx) => {
    tx.insert("SchemaVersions", { version_id: newId("sv"), version: SCHEMA_VERSION, applied_at: now, applied_by: "seed", notes: "Local development workbook (synthetic data)" });
    tx.insert("Branches", { branch_id: branchId, branch_code: "BLR", branch_name: "Gurukul Bangalore (demo data)", city: "Bengaluru", timezone: tz, workbook_id: "local-branch-blr", status: "active", created_at: now, created_by: "seed", updated_at: now });
    for (const role of ROLES) tx.insert("RolePermissions", { role, permissions: DEFAULT_ROLE_PERMISSIONS[role].join(","), updated_at: now, updated_by: "seed" });
    for (const s of staff) {
      tx.insert("Staff", { staff_id: s.id, login_id: s.login, display_name: s.name, email: "", branch_id: branchId, role: s.role, preferred_language: "", status: "active", auth_version: 1, failed_attempts: 0, must_change_password: "false", created_at: now, created_by: "seed", updated_at: now });
    }
    // Demo schedule values only — NOT institutional rules (see decision register).
    // Collection schedule confirmed for Gurukul Bangalore in the requirements survey.
    const demo: Record<string, string> = { parcel_transfer_cutoff: "17:30", parcel_collection_start: "18:00", parcel_collection_end: "20:00", gate_locations: "Security gate" };
    for (const [k, v] of Object.entries(demo)) tx.insert("BranchSettings", { setting_id: `${branchId}:${k}`, branch_id: branchId, setting_key: k, setting_value: v, updated_at: now, updated_by: "seed" });
  });

  const branch = await runtime.branch(branchId);
  await branch.writer.submit((tx) => {
    const floors = ["Demo Floor 1", "Demo Floor 2", "Demo Floor 3"].map((label, i) => {
      const id = newId("flr");
      tx.insert("Floors", { floor_id: id, label, sort_order: i + 1, status: "active", created_at: now, updated_at: now });
      return id;
    });
    let n = 0;
    floors.forEach((floorId, fi) => {
      for (let room = 1; room <= 6; room += 1) {
        for (let bed = 1; bed <= 3; bed += 1) {
          n += 1;
          const memberId = `AG${String(100 + n).padStart(4, "0")}`;
          tx.insert("Students", { student_id: newId("stu"), member_id: memberId, display_name: `Demo Student ${memberId}`, room: `D${fi + 1}0${room}`, floor_id: floorId, status: "active", source: "seed", created_at: now, created_by: "seed", updated_at: now, updated_by: "seed" });
        }
      }
    });
    const today = localDateKey(Date.now(), tz);
    tx.insert("LaundryCycles", { cycle_id: newId("cyc"), label: `Demo cycle ${today}`, collection_date: today, expected_return_date: localDateKey(Date.now() + 2 * 86400000, tz), status: "open", opened_at: now, opened_by: "seed", notes: "Synthetic demo cycle", updated_at: now });
  });

  await seedLoadTestStaff(runtime, branchId, Number(process.env.HL_SEED_LOADTEST_STAFF ?? 0));

  const lines = [
    "HOSTEL LOOP — LOCAL DEMO SIGN-IN (synthetic data, local development only)",
    `Generated ${now}. Regenerated whenever .data/ is deleted.`,
    "",
    ...staff.map((s) => `${s.role.padEnd(24)} login: ${s.login.padEnd(34)} pin: ${s.pin}`),
    "",
    "Member IDs 900101–900154 are synthetic demo students.",
  ];
  await mkdir(runtime.config.localDataDir, { recursive: true });
  await writeFile(path.join(runtime.config.localDataDir, "DEMO-CREDENTIALS.txt"), lines.join("\n"), { mode: 0o600 });
}

/**
 * LOAD TEST ONLY (local storage): N synthetic staff across operational roles sharing one
 * generated test password, plus 10 synthetic students per staff member. Written to
 * LOADTEST-CREDENTIALS.json in the local data folder, for tests/load/run-load-test.mjs.
 */
async function seedLoadTestStaff(runtime: Runtime, branchId: string, n: number): Promise<void> {
  if (!n || runtime.config.storage !== "local") return;
  const pin = temporaryPin();
  const hash = await hashPassword(pin);
  const roles: Role[] = ["laundry_operator", "security_gate_operator", "parcel_room_operator"];
  const now = new Date().toISOString();
  const staff = Array.from({ length: n }, (_, i) => ({ id: newId("stf"), login: `load.${String(i + 1).padStart(3, "0")}`, role: roles[i % 3] }));
  await runtime.credentialsWriter.submit((tx) => staff.forEach((s) => tx.insert("StaffCredentials", { staff_id: s.id, password_hash: hash, updated_at: now })));
  await runtime.centralWriter.submit((tx) =>
    staff.forEach((s) => tx.insert("Staff", { staff_id: s.id, login_id: s.login, display_name: `Load ${s.login}`, branch_id: branchId, role: s.role, preferred_language: "en", status: "active", auth_version: 1, failed_attempts: 0, must_change_password: "false", created_at: now, created_by: "loadtest-seed", updated_at: now })),
  );
  const branch = await runtime.branch(branchId);
  const floorId = String(branch.store.all("Floors")[0]?.floor_id ?? "");
  await branch.writer.submit((tx) => {
    for (let i = 0; i < n * 10; i += 1) {
      const memberId = String(700000 + i);
      tx.insert("Students", { student_id: newId("stu"), member_id: memberId, display_name: `Load Student ${memberId}`, room: `L${Math.floor(i / 10)}`, floor_id: floorId, status: "active", source: "loadtest-seed", created_at: now, created_by: "seed", updated_at: now, updated_by: "seed" });
    }
  });
  await writeFile(
    path.join(runtime.config.localDataDir, "LOADTEST-CREDENTIALS.json"),
    JSON.stringify({ pin, floorId, staff: staff.map((s) => ({ login: s.login, role: s.role })), studentBase: 700000, studentsPerStaff: 10 }),
    { mode: 0o600 },
  );
}
