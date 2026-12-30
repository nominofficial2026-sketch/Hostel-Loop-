import "server-only";
import { AppError } from "../errors";
import { newId } from "../ids";
import { num, str } from "../ops/types";
import type { Rec } from "../db/store";
import type { Runtime } from "../runtime";
import { branchSettings, isLocked } from "./actor";
import { verifyDummy, verifyPassword } from "./password";
import { parseClock, zonedParts } from "@/lib/shared/time";

/** Confirmed strict policy: 5 wrong PINs lock the account until an admin unlocks it. */
export const MAX_PIN_FAILURES = 5;
const ALERT_AFTER = 3;

function centralAudit(runtime: Runtime, staff: Rec, action: string, detail: string, meta: { ip: string; device: string }) {
  return runtime.centralWriter
    .submit((tx) =>
      tx.insert("CentralAudit", {
        event_id: newId("aud"),
        occurred_at: new Date().toISOString(),
        actor_id: str(staff.staff_id),
        actor_role: str(staff.role),
        branch_id: str(staff.branch_id),
        action,
        record_type: "Staff",
        record_id: str(staff.staff_id),
        detail: `${detail} · ip ${meta.ip} · ${meta.device.slice(0, 120)}`,
      }),
    )
    .catch(() => undefined);
}

/** In-app alert to the branch's staff managers (monitoring requirement: unusual events). */
async function securityAlert(runtime: Runtime, branchId: string, n: { kind: string; title: string; body: string; dedupeKey: string; recordId: string }): Promise<void> {
  try {
    const branch = await runtime.branch(branchId);
    await branch.writer.submit((tx) => {
      if (tx.find("Notifications", (r) => r.dedupe_key === n.dedupeKey && r.status === "open")) return;
      tx.insert("Notifications", { notification_id: newId("ntf"), audience: "staff.manage", kind: n.kind, title: n.title, body: n.body, record_type: "Staff", record_id: n.recordId, dedupe_key: n.dedupeKey, status: "open", created_at: new Date().toISOString() });
    });
  } catch {
    // alerts must never block sign-in
  }
}

/**
 * Verifies a staff member's PIN with constant-ish timing. Failures are counted in the Staff tab;
 * the 5th locks the account until an admin unlocks it. Every outcome is audited centrally.
 */
export async function checkPin(runtime: Runtime, staff: Rec | undefined, pin: string, meta: { ip: string; device: string; purpose: "sign-in" | "unlock" }): Promise<Rec> {
  const generic = new AppError(401, "INVALID_CREDENTIALS", "Staff ID or PIN is not correct.", { retryable: false });
  if (!staff) {
    await verifyDummy(pin);
    throw generic;
  }
  const staffId = str(staff.staff_id);
  if (isLocked(staff)) {
    await verifyDummy(pin);
    throw new AppError(423, "ACCOUNT_LOCKED", "This account is locked after too many wrong PINs. Ask your branch admin to unlock it.", { retryable: false });
  }
  if (staff.status !== "active") {
    await verifyDummy(pin);
    throw generic;
  }
  const cred = runtime.credentials.get("StaffCredentials", staffId);
  const ok = /^\d{6}$/.test(pin) && cred ? await verifyPassword(pin, str(cred.password_hash)) : await verifyDummy(pin);
  if (!ok) {
    const attempts = num(staff.failed_attempts) + 1;
    const locked = attempts >= MAX_PIN_FAILURES;
    await runtime.centralWriter.submit((tx) => tx.update("Staff", staffId, { failed_attempts: attempts, locked_until: locked ? "admin" : "" })).catch(() => undefined);
    void centralAudit(runtime, staff, locked ? "auth.locked" : "auth.failed", `${meta.purpose}: wrong PIN (${attempts}/${MAX_PIN_FAILURES})`, meta);
    if (attempts >= ALERT_AFTER) {
      void securityAlert(runtime, str(staff.branch_id), {
        kind: locked ? "account_locked" : "failed_pins",
        title: locked ? `${staff.display_name}'s account is locked` : `Repeated wrong PINs for ${staff.display_name}`,
        body: locked ? "5 wrong PINs. Unlock it in Staff and Permissions after checking with the person." : `${attempts} wrong PINs in a row.`,
        dedupeKey: `auth:${staffId}:${locked ? "locked" : "failed"}`,
        recordId: staffId,
      });
    }
    if (locked) throw new AppError(423, "ACCOUNT_LOCKED", "Too many wrong PINs. This account is now locked. Ask your branch admin to unlock it.", { retryable: false });
    throw new AppError(401, "INVALID_CREDENTIALS", `Staff ID or PIN is not correct. ${MAX_PIN_FAILURES - attempts} attempt(s) left before the account locks.`, { retryable: false });
  }
  await runtime.centralWriter.submit((tx) => tx.update("Staff", staffId, { failed_attempts: 0, ...(meta.purpose === "sign-in" ? { last_login_at: new Date().toISOString() } : {}) })).catch(() => undefined);
  void centralAudit(runtime, staff, meta.purpose === "sign-in" ? "auth.signed_in" : "auth.unlocked_screen", meta.purpose, meta);
  if (meta.purpose === "sign-in") void outsideHoursAlert(runtime, staff);
  return staff;
}

/** Alert when someone (other than 24/7 gate staff) signs in outside the branch's usual hours. */
async function outsideHoursAlert(runtime: Runtime, staff: Rec): Promise<void> {
  if (staff.role === "security_gate_operator") return;
  const branchId = str(staff.branch_id);
  const hours = branchSettings(runtime, branchId).working_hours;
  const [a, b] = String(hours).split("-").map((x) => parseClock(x));
  if (!a || !b) return;
  const tz = str(runtime.central.get("Branches", branchId)?.timezone) || "Asia/Kolkata";
  const p = zonedParts(Date.now(), tz);
  const m = p.hour * 60 + p.minute;
  const start = a.hour * 60 + a.minute;
  const end = b.hour * 60 + b.minute;
  const inside = start <= end ? m >= start && m <= end : m >= start || m <= end;
  if (inside) return;
  await securityAlert(runtime, branchId, {
    kind: "outside_hours",
    title: `${staff.display_name} signed in outside working hours`,
    body: `Sign-in at ${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")} (usual hours ${hours}).`,
    dedupeKey: `auth:${staff.staff_id}:hours:${p.year}-${p.month}-${p.day}`,
    recordId: str(staff.staff_id),
  });
}
