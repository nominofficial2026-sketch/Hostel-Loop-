import type { NextRequest } from "next/server";
import { z } from "zod";
import { getRuntime } from "@/lib/server/runtime";
import { AppError, toErrorBody } from "@/lib/server/errors";
import { assertSameOrigin, clientIp, json, rateLimit, readJson } from "@/lib/server/http";
import { hashPassword, pinProblems } from "@/lib/server/auth/password";
import { newId } from "@/lib/server/ids";
import { DEFAULT_ROLE_PERMISSIONS, ROLES } from "@/lib/shared/permissions";
import { SCHEMA_VERSION } from "@/lib/server/sheets/schema";
import { requireSetupAccess, setupStatus } from "@/lib/server/setup";
import { readInstall } from "@/lib/server/install";

const body = z.object({
  branch_code: z.string().trim().toUpperCase().regex(/^[A-Z][A-Z0-9]{1,5}$/),
  branch_name: z.string().trim().min(2).max(120),
  timezone: z.string().trim().min(3).max(60),
  workbook_id: z.string().trim().max(120).optional().default(""),
  login_id: z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,40}$/),
  display_name: z.string().trim().min(1).max(120),
  pin: z.string().regex(/^\d{6}$/, "The PIN must be exactly 6 digits."),
  transfer_cutoff: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).default("17:30"),
  collection_start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).default("18:00"),
  collection_end: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).default("20:00"),
});

export async function GET(req: NextRequest) {
  try {
    return json({ ok: true, data: await setupStatus(req) });
  } catch (error) {
    const { status, body: b } = toErrorBody(error);
    return json(b, status);
  }
}

/**
 * One-time first-administrator setup (wizard step 4). Works only for whoever opened the setup
 * link from the server console, only once storage exists, and only while the Staff tab is empty.
 */
export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    rateLimit(`setup:${clientIp(req)}`, 10, 15 * 60 * 1000);
    const runtime = await getRuntime();
    requireSetupAccess(req);
    if (runtime.config.setupOnly) throw new AppError(409, "STORAGE_FIRST", "Create the spreadsheets first (step 3).", { retryable: false });
    if (runtime.central.count("Staff") > 0) throw new AppError(409, "ALREADY_SET_UP", "Setup is already complete.", { retryable: false });
    const p = body.safeParse(await readJson(req, 10_000));
    if (!p.success) throw new AppError(422, "VALIDATION_ERROR", p.error.issues[0]?.message ?? "Invalid input.", { retryable: false });
    const problems = pinProblems(p.data.pin, { loginId: p.data.login_id });
    if (problems.length) throw new AppError(422, "WEAK_PIN", problems.join(" "), { retryable: false });
    try {
      new Intl.DateTimeFormat("en", { timeZone: p.data.timezone });
    } catch {
      throw new AppError(422, "VALIDATION_ERROR", "Timezone must be an IANA name such as Asia/Kolkata.", { retryable: false });
    }
    const workbookId = p.data.workbook_id || readInstall().storage?.branchWorkbookId || (runtime.config.storage === "local" ? `local-branch-${p.data.branch_code.toLowerCase()}` : "");
    if (!workbookId) throw new AppError(422, "WORKBOOK_REQUIRED", "Paste the ID of the empty branch Google Sheet shared with the service account.", { retryable: false });

    const now = new Date().toISOString();
    const staffId = newId("stf");
    const branchId = `br_${p.data.branch_code.toLowerCase()}`;
    const hash = await hashPassword(p.data.pin);
    await runtime.credentialsWriter.submit((tx) => tx.insert("StaffCredentials", { staff_id: staffId, password_hash: hash, updated_at: now }));
    await runtime.centralWriter.submit((tx) => {
      if (tx.all("Staff").length) throw new AppError(409, "ALREADY_SET_UP", "Setup is already complete.", { retryable: false });
      tx.insert("SchemaVersions", { version_id: newId("sv"), version: SCHEMA_VERSION, applied_at: now, applied_by: staffId, notes: "Initial setup" });
      tx.insert("Branches", { branch_id: branchId, branch_code: p.data.branch_code, branch_name: p.data.branch_name, city: "", timezone: p.data.timezone, workbook_id: workbookId, status: "active", created_at: now, created_by: staffId, updated_at: now });
      for (const role of ROLES) if (!tx.get("RolePermissions", role)) tx.insert("RolePermissions", { role, permissions: DEFAULT_ROLE_PERMISSIONS[role].join(","), updated_at: now, updated_by: staffId });
      tx.insert("Staff", { staff_id: staffId, login_id: p.data.login_id, display_name: p.data.display_name, email: "", branch_id: branchId, role: "central_super_admin", preferred_language: "", status: "active", auth_version: 1, failed_attempts: 0, must_change_password: "false", created_at: now, created_by: "setup", updated_at: now });
      // Collection schedule confirmed for Gurukul Bangalore (editable later in Branch Settings).
      const schedule: Record<string, string> = { parcel_transfer_cutoff: p.data.transfer_cutoff, parcel_collection_start: p.data.collection_start, parcel_collection_end: p.data.collection_end };
      for (const [k, v] of Object.entries(schedule)) tx.insert("BranchSettings", { setting_id: `${branchId}:${k}`, branch_id: branchId, setting_key: k, setting_value: v, updated_at: now, updated_by: staffId });
      tx.insert("CentralAudit", { event_id: newId("aud"), occurred_at: now, actor_id: staffId, actor_role: "central_super_admin", branch_id: branchId, action: "system.setup", record_type: "Staff", record_id: staffId, detail: "First administrator created" });
    });
    await runtime.branch(branchId); // provisions + validates the branch workbook now
    return json({ ok: true, data: { branch_id: branchId } });
  } catch (error) {
    const { status, body: b } = toErrorBody(error);
    return json(b, status);
  }
}
