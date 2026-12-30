import type { Look } from "@/lib/shared/look";
import { CENTRAL_ROLES, isPermission, type Permission, type Role } from "@/lib/shared/permissions";
import { clockSchema, SETTING_KEYS, type SettingKey } from "@/lib/shared/validation";
import { AppError } from "../errors";
import { newId } from "../ids";
import { hashPassword, pinProblems, temporaryPin, verifyPassword } from "../auth/password";
import type { Actor } from "../auth/actor";
import { endAllDevices, endDevice } from "../auth/devices";
import type { OpHandler } from "../ops/types";
import { num, pick, str } from "../ops/types";

const STAFF_FIELDS = ["login_id", "display_name", "email", "branch_id", "role", "extra_permissions", "revoked_permissions", "status"];
const PRIVILEGED: Permission[] = ["branch.all", "staff.manage.central", "settings.central.manage", "corrections.override"];

function assertCanManage(actor: Actor, targetBranch: string, role: Role, extra: string[], existing?: Record<string, unknown>): void {
  if (actor.permissions.has("staff.manage.central")) return;
  if (!actor.permissions.has("staff.manage")) throw new AppError(403, "FORBIDDEN", "You cannot manage staff.", { retryable: false });
  if (targetBranch !== actor.branchId || (existing && existing.branch_id !== actor.branchId)) throw new AppError(403, "BRANCH_FORBIDDEN", "You can only manage staff of your own branch.", { retryable: false });
  if (CENTRAL_ROLES.includes(role) || (existing && CENTRAL_ROLES.includes(existing.role as Role))) throw new AppError(403, "FORBIDDEN", "Only central administrators can assign central roles.", { retryable: false });
  if (extra.some((p) => PRIVILEGED.includes(p as Permission))) throw new AppError(403, "FORBIDDEN", "Only central administrators can grant central permissions.", { retryable: false });
}

export const floorUpsert: OpHandler<{ floor_id?: string; label: string; sort_order: number; status: "active" | "inactive" }> = {
  scope: "branch",
  permission: ["settings.branch.manage"],
  run(ctx, tx, p, fx) {
    const dup = tx.find("Floors", (f) => str(f.label).toLowerCase() === p.label.toLowerCase() && f.floor_id !== p.floor_id);
    if (dup) throw new AppError(409, "FLOOR_EXISTS", "A floor with this name already exists.", { retryable: false });
    if (p.floor_id) {
      const before = tx.get("Floors", p.floor_id);
      if (!before) throw new AppError(404, "NOT_FOUND", "Floor not found.", { retryable: false });
      const after = tx.update("Floors", p.floor_id, { label: p.label, sort_order: p.sort_order, status: p.status, updated_at: ctx.nowIso });
      fx.audit("floor.updated", "Floor", p.floor_id, pick(before, ["label", "sort_order", "status"]), pick(after, ["label", "sort_order", "status"]));
      return { floor_id: p.floor_id };
    }
    const rec = tx.insert("Floors", { floor_id: newId("flr"), label: p.label, sort_order: p.sort_order, status: p.status, created_at: ctx.nowIso, updated_at: ctx.nowIso });
    fx.audit("floor.created", "Floor", str(rec.floor_id), null, pick(rec, ["label", "sort_order", "status"]));
    return { floor_id: rec.floor_id };
  },
};

export const settingsUpdate: OpHandler<{ values: Record<string, string> }> = {
  scope: "central",
  permission: ["settings.branch.manage"],
  run(ctx, tx, p, fx) {
    const changed: Record<string, { from: string; to: string }> = {};
    for (const [key, raw] of Object.entries(p.values)) {
      if (!(key in SETTING_KEYS)) throw new AppError(422, "UNKNOWN_SETTING", `Unknown setting ${key}.`, { retryable: false });
      const def = SETTING_KEYS[key as SettingKey];
      const value = raw.trim();
      if (def.type === "clock" && !clockSchema.safeParse(value).success) throw new AppError(422, "VALIDATION_ERROR", `${def.label} must be HH:MM (24-hour) or empty.`, { retryable: false });
      if (def.type === "number" && (!/^\d{1,4}$/.test(value) || Number(value) <= 0)) throw new AppError(422, "VALIDATION_ERROR", `${def.label} must be a positive whole number.`, { retryable: false });
      if (def.type === "bool" && value !== "true" && value !== "false") throw new AppError(422, "VALIDATION_ERROR", `${def.label} must be true or false.`, { retryable: false });
      if (key === "correction_window_minutes" && Number(value) > 120) throw new AppError(422, "VALIDATION_ERROR", "Correction window cannot exceed 120 minutes.", { retryable: false });
      const id = `${ctx.branchId}:${key}`;
      const existing = tx.get("BranchSettings", id);
      if (existing && str(existing.setting_value) === value) continue;
      if (existing) tx.update("BranchSettings", id, { setting_value: value, updated_at: ctx.nowIso, updated_by: ctx.actor.staffId });
      else tx.insert("BranchSettings", { setting_id: id, branch_id: ctx.branchId, setting_key: key, setting_value: value, updated_at: ctx.nowIso, updated_by: ctx.actor.staffId });
      changed[key] = { from: str(existing?.setting_value ?? ctx.settings[key as SettingKey]), to: value };
    }
    const start = p.values.parcel_collection_start ?? ctx.settings.parcel_collection_start;
    const end = p.values.parcel_collection_end ?? ctx.settings.parcel_collection_end;
    if ((start && !end) || (!start && end)) throw new AppError(422, "VALIDATION_ERROR", "Set both the collection window start and end, or neither.", { retryable: false });
    if (Object.keys(changed).length) fx.audit("settings.updated", "BranchSettings", ctx.branchId, Object.fromEntries(Object.entries(changed).map(([k, v]) => [k, v.from])), Object.fromEntries(Object.entries(changed).map(([k, v]) => [k, v.to])));
    return { changed: Object.keys(changed) };
  },
};

type StaffPayload = { staff_id?: string; login_id: string; display_name: string; email?: string; branch_id: string; role: Role; status: "active" | "suspended"; extra_permissions?: string[]; revoked_permissions?: string[] };

export const staffUpsert: OpHandler<StaffPayload, { staffId: string; temp: string | null }> = {
  scope: "central",
  permission: ["staff.manage", "staff.manage.central"],
  async prepare(ctx, p) {
    const existing = p.staff_id ? ctx.runtime.central.get("Staff", p.staff_id) : undefined;
    if (p.staff_id && !existing) throw new AppError(404, "NOT_FOUND", "Staff member not found.", { retryable: false });
    assertCanManage(ctx.actor, p.branch_id, p.role, p.extra_permissions ?? [], existing);
    if (!ctx.runtime.central.get("Branches", p.branch_id)) throw new AppError(422, "BRANCH_NOT_FOUND", "Choose an existing branch.", { retryable: false });
    if (existing) return { staffId: p.staff_id!, temp: null };
    const staffId = newId("stf");
    const temp = temporaryPin();
    const hash = await hashPassword(temp);
    await ctx.runtime.credentialsWriter.submit((tx) => tx.insert("StaffCredentials", { staff_id: staffId, password_hash: hash, updated_at: new Date().toISOString() }));
    return { staffId, temp };
  },
  run(ctx, tx, p, fx, prep) {
    const loginClash = tx.find("Staff", (s) => s.login_id === p.login_id && s.staff_id !== prep.staffId);
    if (loginClash) throw new AppError(409, "LOGIN_EXISTS", "That sign-in ID is already used.", { retryable: false });
    const extra = (p.extra_permissions ?? []).filter(isPermission).join(",");
    const revoked = (p.revoked_permissions ?? []).filter(isPermission).join(",");
    const values = { login_id: p.login_id, display_name: p.display_name, email: p.email ?? "", branch_id: p.branch_id, role: p.role, extra_permissions: extra, revoked_permissions: revoked, status: p.status };
    const existing = tx.get("Staff", prep.staffId);
    if (existing) {
      if (prep.staffId === ctx.actor.staffId && (p.status !== "active" || p.role !== existing.role)) throw new AppError(422, "SELF_LOCKOUT", "You cannot change your own role or suspend yourself.", { retryable: false });
      const revokeSessions = p.status !== existing.status || p.role !== existing.role || p.branch_id !== existing.branch_id;
      const after = tx.update("Staff", prep.staffId, { ...values, auth_version: revokeSessions ? num(existing.auth_version) + 1 : existing.auth_version, updated_at: ctx.nowIso });
      if (revokeSessions) endAllDevices(tx, prep.staffId, ctx.actor.staffId, ctx.nowIso);
      fx.audit("staff.updated", "Staff", prep.staffId, pick(existing, STAFF_FIELDS), pick(after, STAFF_FIELDS));
      return { staff_id: prep.staffId };
    }
    tx.insert("Staff", { staff_id: prep.staffId, ...values, preferred_language: "", auth_version: 1, failed_attempts: 0, must_change_password: "true", created_at: ctx.nowIso, created_by: ctx.actor.staffId, updated_at: ctx.nowIso });
    fx.audit("staff.created", "Staff", prep.staffId, null, values);
    return { staff_id: prep.staffId, __secret: { temporary_pin: prep.temp } };
  },
};

/** Confirmed: only admins (staff.manage / staff.manage.central) reset access, in person. */
export const staffResetPin: OpHandler<{ staff_id: string }, { temp: string }> = {
  scope: "central",
  permission: ["staff.manage", "staff.manage.central"],
  async prepare(ctx, p) {
    const target = ctx.runtime.central.get("Staff", p.staff_id);
    if (!target) throw new AppError(404, "NOT_FOUND", "Staff member not found.", { retryable: false });
    assertCanManage(ctx.actor, str(target.branch_id), target.role as Role, [], target);
    if (p.staff_id === ctx.actor.staffId) throw new AppError(422, "SELF_RESET", "Change your own PIN from your account page.", { retryable: false });
    const temp = temporaryPin();
    const hash = await hashPassword(temp);
    await ctx.runtime.credentialsWriter.submit((tx) => {
      if (tx.get("StaffCredentials", p.staff_id)) tx.update("StaffCredentials", p.staff_id, { password_hash: hash, updated_at: new Date().toISOString() });
      else tx.insert("StaffCredentials", { staff_id: p.staff_id, password_hash: hash, updated_at: new Date().toISOString() });
    });
    return { temp };
  },
  run(ctx, tx, p, fx, prep) {
    const target = tx.get("Staff", p.staff_id)!;
    tx.update("Staff", p.staff_id, { auth_version: num(target.auth_version) + 1, must_change_password: "true", failed_attempts: 0, locked_until: "", updated_at: ctx.nowIso });
    endAllDevices(tx, p.staff_id, ctx.actor.staffId, ctx.nowIso);
    fx.audit("staff.pin_reset", "Staff", p.staff_id, null, null, "Temporary PIN issued in person; all sessions revoked; account unlocked");
    return { staff_id: p.staff_id, __secret: { temporary_pin: prep.temp } };
  },
};

/** Strict policy: a locked account stays locked until an admin unlocks it (or resets the PIN). */
export const staffUnlock: OpHandler<{ staff_id: string }> = {
  scope: "central",
  permission: ["staff.manage", "staff.manage.central"],
  run(ctx, tx, p, fx) {
    const target = tx.get("Staff", p.staff_id);
    if (!target) throw new AppError(404, "NOT_FOUND", "Staff member not found.", { retryable: false });
    assertCanManage(ctx.actor, str(target.branch_id), target.role as Role, [], target);
    tx.update("Staff", p.staff_id, { failed_attempts: 0, locked_until: "", updated_at: ctx.nowIso });
    fx.audit("staff.unlocked", "Staff", p.staff_id, { locked_until: target.locked_until }, { locked_until: "" });
    return { staff_id: p.staff_id };
  },
};

export const staffLanguage: OpHandler<{ language: "en" | "kn" | "hi" }> = {
  scope: "central",
  permission: ["dashboard.view"],
  run(ctx, tx, p, fx) {
    const before = tx.get("Staff", ctx.actor.staffId);
    if (!before) throw new AppError(404, "NOT_FOUND", "Staff record not found.", { retryable: false });
    if (before.preferred_language === p.language) return { language: p.language };
    tx.update("Staff", ctx.actor.staffId, { preferred_language: p.language, updated_at: ctx.nowIso });
    fx.audit("staff.language_set", "Staff", ctx.actor.staffId, { preferred_language: before.preferred_language }, { preferred_language: p.language });
    return { language: p.language };
  },
};

/** A person changes their own display name. Records keep the staff ID, so every list shows the new name at once. */
export const staffRename: OpHandler<{ display_name: string }> = {
  scope: "central",
  permission: ["dashboard.view"],
  run(ctx, tx, p, fx) {
    const name = p.display_name.replace(/\s+/g, " ");
    const before = tx.get("Staff", ctx.actor.staffId);
    if (!before) throw new AppError(404, "NOT_FOUND", "Staff record not found.", { retryable: false });
    if (before.display_name === name) return { display_name: name };
    // Two people with one name would make "who did this" unclear.
    const taken = tx.find("Staff", (s) => s.staff_id !== ctx.actor.staffId && str(s.display_name).trim().toLowerCase() === name.toLowerCase());
    if (taken) throw new AppError(409, "NAME_TAKEN", "Someone else already uses this name. Add an initial or surname.", { retryable: false });
    tx.update("Staff", ctx.actor.staffId, { display_name: name, updated_at: ctx.nowIso });
    fx.audit("staff.renamed", "Staff", ctx.actor.staffId, { display_name: before.display_name }, { display_name: name });
    return { display_name: name };
  },
};

/** The person's own look. Not audited: it changes nothing but their own screen. */
export const staffAppearance: OpHandler<Look> = {
  scope: "central",
  permission: ["dashboard.view"],
  run(ctx, tx, p) {
    if (!tx.get("Staff", ctx.actor.staffId)) throw new AppError(404, "NOT_FOUND", "Staff record not found.", { retryable: false });
    tx.update("Staff", ctx.actor.staffId, { appearance: JSON.stringify(p), updated_at: ctx.nowIso });
    return p;
  },
};

export const staffChangePin: OpHandler<{ current_pin: string; new_pin: string }, { ok: true }> = {
  scope: "central",
  permission: ["dashboard.view"],
  async prepare(ctx, p) {
    const cred = ctx.runtime.credentials.get("StaffCredentials", ctx.actor.staffId);
    if (!cred || !(await verifyPassword(p.current_pin, str(cred.password_hash)))) throw new AppError(422, "WRONG_PIN", "Your current PIN is not correct.", { retryable: false });
    const problems = pinProblems(p.new_pin, { loginId: ctx.actor.loginId });
    if (problems.length) throw new AppError(422, "WEAK_PIN", problems.join(" "), { retryable: false });
    if (p.new_pin === p.current_pin) throw new AppError(422, "WEAK_PIN", "Choose a PIN different from the current one.", { retryable: false });
    const hash = await hashPassword(p.new_pin);
    await ctx.runtime.credentialsWriter.submit((tx) => tx.update("StaffCredentials", ctx.actor.staffId, { password_hash: hash, updated_at: new Date().toISOString() }));
    return { ok: true };
  },
  run(ctx, tx, _p, fx) {
    const staff = tx.get("Staff", ctx.actor.staffId)!;
    const authVersion = num(staff.auth_version) + 1;
    tx.update("Staff", ctx.actor.staffId, { must_change_password: "false", auth_version: authVersion, updated_at: ctx.nowIso });
    endAllDevices(tx, ctx.actor.staffId, ctx.actor.staffId, ctx.nowIso, ctx.actor.deviceId);
    fx.audit("staff.pin_changed", "Staff", ctx.actor.staffId, null, null, "Other sessions revoked");
    return { auth_version: authVersion };
  },
};

/** A person removes one of their own trusted devices (for example a lost phone). */
export const deviceRemove: OpHandler<{ device_id: string }> = {
  scope: "central",
  permission: ["dashboard.view"],
  run(ctx, tx, p, fx) {
    const device = tx.get("TrustedDevices", p.device_id);
    if (!device || device.staff_id !== ctx.actor.staffId) throw new AppError(404, "NOT_FOUND", "Device not found.", { retryable: false });
    if (device.status !== "active") return { device_id: p.device_id };
    endDevice(tx, p.device_id, ctx.actor.staffId, ctx.nowIso);
    fx.audit("device.removed", "Staff", ctx.actor.staffId, null, null, str(device.label));
    return { device_id: p.device_id };
  },
};

export const branchUpsert: OpHandler<{ branch_id?: string; branch_code: string; branch_name: string; city?: string; timezone: string; workbook_id?: string; status: "active" | "inactive" }> = {
  scope: "central",
  permission: ["settings.central.manage"],
  run(ctx, tx, p, fx) {
    try {
      new Intl.DateTimeFormat("en", { timeZone: p.timezone });
    } catch {
      throw new AppError(422, "VALIDATION_ERROR", "Timezone must be an IANA name such as Asia/Kolkata.", { retryable: false });
    }
    const branchId = p.branch_id ?? `br_${p.branch_code.toLowerCase()}`;
    const codeClash = tx.find("Branches", (b) => b.branch_code === p.branch_code && b.branch_id !== branchId);
    if (codeClash) throw new AppError(409, "BRANCH_CODE_EXISTS", "That branch code is already used.", { retryable: false });
    let workbookId = (p.workbook_id ?? "").trim();
    if (!workbookId && ctx.runtime.config.storage === "local") workbookId = `local-branch-${p.branch_code.toLowerCase()}`;
    if (workbookId && !/^[A-Za-z0-9_-]{5,120}$/.test(workbookId)) throw new AppError(422, "VALIDATION_ERROR", "The workbook ID is not a valid Google Sheets ID.", { retryable: false });
    if (p.status === "active" && !workbookId) throw new AppError(422, "WORKBOOK_REQUIRED", "Create an empty Google Sheet, share it with the service account, and paste its ID before activating the branch.", { retryable: false });
    const used = tx.find("Branches", (b) => b.workbook_id === workbookId && b.branch_id !== branchId && workbookId !== "");
    if (used) throw new AppError(409, "WORKBOOK_IN_USE", "That workbook already belongs to another branch.", { retryable: false });
    const values = { branch_code: p.branch_code, branch_name: p.branch_name, city: p.city ?? "", timezone: p.timezone, workbook_id: workbookId, status: p.status };
    const existing = tx.get("Branches", branchId);
    if (existing) {
      if (existing.workbook_id && existing.workbook_id !== workbookId) throw new AppError(409, "WORKBOOK_LOCKED", "A branch's workbook cannot be swapped here. Archive and migrate it with the documented procedure.", { retryable: false });
      const after = tx.update("Branches", branchId, { ...values, updated_at: ctx.nowIso });
      fx.audit("branch.updated", "Branch", branchId, pick(existing, Object.keys(values)), pick(after, Object.keys(values)));
    } else {
      tx.insert("Branches", { branch_id: branchId, ...values, created_at: ctx.nowIso, created_by: ctx.actor.staffId, updated_at: ctx.nowIso });
      fx.audit("branch.created", "Branch", branchId, null, values);
    }
    return { branch_id: branchId, workbook_id: workbookId };
  },
};

export const rolePermissionsUpdate: OpHandler<{ role: Role; permissions: string[] }> = {
  scope: "central",
  permission: ["settings.central.manage"],
  run(ctx, tx, p, fx) {
    const perms = [...new Set(p.permissions.filter(isPermission))];
    if (p.role === "central_super_admin") throw new AppError(422, "ALWAYS_EVERYTHING", "The Central Super Admin can always do everything. This cannot be changed.", { retryable: false });
    const before = tx.get("RolePermissions", p.role);
    if (before) tx.update("RolePermissions", p.role, { permissions: perms.join(","), updated_at: ctx.nowIso, updated_by: ctx.actor.staffId });
    else tx.insert("RolePermissions", { role: p.role, permissions: perms.join(","), updated_at: ctx.nowIso, updated_by: ctx.actor.staffId });
    fx.audit("role.permissions_updated", "RolePermissions", p.role, before ? { permissions: before.permissions } : null, { permissions: perms.join(",") });
    return { role: p.role, permissions: perms };
  },
};
