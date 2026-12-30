import "server-only";
import { cookies } from "next/headers";
import { AppError } from "../errors";
import { getRuntime, type Runtime } from "../runtime";
import { decodeSession, sessionLocked, SESSION_COOKIE, type SessionPayload } from "./session";
import { DEFAULT_ROLE_PERMISSIONS, effectivePermissions, isRole, parsePermissionList, type Permission, type Role } from "@/lib/shared/permissions";
import { DEFAULT_SETTINGS, type SettingKey } from "@/lib/shared/validation";
import type { Rec } from "../db/store";
import { isTrusted } from "./devices";

export interface Actor {
  staffId: string;
  loginId: string;
  name: string;
  role: Role;
  branchId: string;
  branchCode: string;
  branchName: string;
  timeZone: string;
  permissions: Set<Permission>;
  language: "en" | "kn" | "hi" | "";
  mustChangePassword: boolean;
  allBranches: boolean;
  sessionAct: number;
  /** Set when this sign-in is on a device the person chose to trust. */
  deviceId: string;
}

export function rolePermissions(runtime: Runtime, role: Role): Permission[] {
  // The top admin can always manage everything: a stored list would miss abilities added by an update,
  // and nobody would be left who could put them back.
  if (role === "central_super_admin") return DEFAULT_ROLE_PERMISSIONS[role];
  const row = runtime.central.get("RolePermissions", role);
  // A list no person ever changed (written by set-up) follows the app's own defaults, so
  // an update that moves a job from one role to another reaches branches that are already running.
  if (!String(row?.updated_by ?? "").startsWith("stf_")) return DEFAULT_ROLE_PERMISSIONS[role];
  if (row && String(row.permissions ?? "").trim()) return parsePermissionList(row.permissions);
  return DEFAULT_ROLE_PERMISSIONS[role];
}

/** Locked by too many wrong PINs: "admin" = until an admin unlocks; an ISO time = until then. */
export function isLocked(staff: Rec, now = Date.now()): boolean {
  const v = String(staff.locked_until ?? "");
  if (!v) return false;
  if (v === "admin") return true;
  const t = Date.parse(v);
  return Number.isFinite(t) && t > now;
}

export function actorFromStaff(runtime: Runtime, staff: Rec, session?: SessionPayload): Actor | null {
  if (staff.status !== "active" || isLocked(staff)) return null;
  const role = String(staff.role);
  if (!isRole(role)) return null;
  const branch = runtime.central.get("Branches", String(staff.branch_id));
  if (!branch || branch.status !== "active") return null;
  const permissions = effectivePermissions({
    roleBundle: rolePermissions(runtime, role),
    extra: parsePermissionList(staff.extra_permissions),
    revoked: parsePermissionList(staff.revoked_permissions),
  });
  const lang = String(staff.preferred_language ?? "");
  return {
    staffId: String(staff.staff_id),
    loginId: String(staff.login_id),
    name: String(staff.display_name),
    role,
    branchId: String(branch.branch_id),
    branchCode: String(branch.branch_code),
    branchName: String(branch.branch_name),
    timeZone: String(branch.timezone || "Asia/Kolkata"),
    permissions,
    language: lang === "en" || lang === "kn" || lang === "hi" ? lang : "",
    mustChangePassword: String(staff.must_change_password) === "true" || staff.must_change_password === true,
    allBranches: permissions.has("branch.all"),
    sessionAct: session?.act ?? Date.now(),
    deviceId: session?.dev ?? "",
  };
}

/** The verified session and its staff row, ignoring the quick lock (used by unlock/heartbeat). */
export async function getSession(): Promise<{ session: SessionPayload; staff: Rec } | null> {
  const runtime = await getRuntime();
  const jar = await cookies();
  const session = decodeSession(jar.get(SESSION_COOKIE)?.value, runtime.config.sessionSecret);
  if (!session) return null;
  const staff = runtime.central.get("Staff", session.sub);
  if (!staff || (Number(staff.auth_version) || 0) !== session.av) return null; // revoked
  if (session.dev && !isTrusted(runtime, session.dev, session.sub)) return null; // signed out or removed
  return { session, staff };
}

/** Resolves the signed-in staff member from the session cookie, re-checking the Staff tab. */
export async function getActor(opts: { allowLocked?: boolean } = {}): Promise<Actor | null> {
  const runtime = await getRuntime();
  const s = await getSession();
  if (!s) return null;
  if (!opts.allowLocked && sessionLocked(s.session)) return null;
  return actorFromStaff(runtime, s.staff, s.session);
}

export async function requireActor(): Promise<Actor> {
  const s = await getSession();
  if (!s) throw new AppError(401, "NOT_SIGNED_IN", "Your session has ended. Please sign in again.", { retryable: false });
  if (sessionLocked(s.session)) throw new AppError(423, "SESSION_LOCKED", "The screen is locked. Enter your PIN to continue.", { retryable: false });
  const actor = actorFromStaff(await getRuntime(), s.staff, s.session);
  if (!actor) throw new AppError(401, "NOT_SIGNED_IN", "Your account is not active. Contact your branch admin.", { retryable: false });
  return actor;
}

export function can(actor: Actor, ...any: Permission[]): boolean {
  return any.some((p) => actor.permissions.has(p));
}

export function requirePermission(actor: Actor, ...any: Permission[]): void {
  if (!can(actor, ...any)) throw new AppError(403, "FORBIDDEN", "You do not have permission for this action.", { retryable: false });
}

/**
 * Server-side branch scope. A branch ID supplied by the browser is honoured only for staff
 * holding branch.all; everyone else is pinned to their own branch.
 */
export function resolveBranch(actor: Actor, requested?: string | null): string {
  if (!requested || requested === actor.branchId) return actor.branchId;
  if (!actor.allBranches) throw new AppError(403, "BRANCH_FORBIDDEN", "You can only work with your own branch.", { retryable: false });
  return requested;
}

export function branchSettings(runtime: Runtime, branchId: string): Record<SettingKey, string> {
  const out: Record<string, string> = { ...DEFAULT_SETTINGS };
  for (const row of runtime.central.all("BranchSettings")) {
    if (row.branch_id === branchId) out[String(row.setting_key)] = String(row.setting_value ?? "");
  }
  return out as Record<SettingKey, string>;
}

export function branchInfo(runtime: Runtime, branchId: string): { branchId: string; code: string; name: string; timeZone: string } {
  const b = runtime.central.get("Branches", branchId);
  if (!b) throw new AppError(404, "BRANCH_NOT_FOUND", "Branch not found.");
  return { branchId, code: String(b.branch_code), name: String(b.branch_name), timeZone: String(b.timezone || "Asia/Kolkata") };
}
