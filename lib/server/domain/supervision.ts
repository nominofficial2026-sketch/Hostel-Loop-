import { AppError } from "../errors";
import { newId } from "../ids";
import type { OpHandler } from "../ops/types";
import { num, str } from "../ops/types";
import { intakeFor, returnFor } from "./laundry";

export const exceptionNote: OpHandler<{ exception_id: string; note: string; acknowledge?: boolean }> = {
  scope: "branch",
  permission: ["exceptions.review"],
  run(ctx, tx, p, fx) {
    const exc = tx.get("Exceptions", p.exception_id);
    if (!exc) throw new AppError(404, "NOT_FOUND", "Exception not found.", { retryable: false });
    if (exc.status === "resolved") throw new AppError(409, "ALREADY_RESOLVED", "This exception is already resolved.", { retryable: false });
    const note = `${str(exc.note)}\n[${ctx.nowIso} ${ctx.actor.name}] ${p.note}`.trim();
    const patch: Record<string, string> = { note: note.slice(-4000), updated_at: ctx.nowIso };
    // Acknowledging records that a supervisor has seen it; it never changes counts or custody.
    if (p.acknowledge) Object.assign(patch, { status: "acknowledged", acknowledged_by: ctx.actor.staffId, acknowledged_at: ctx.nowIso });
    tx.update("Exceptions", p.exception_id, patch);
    fx.audit("exception.noted", "Exception", p.exception_id, { status: exc.status }, { status: patch.status ?? exc.status }, p.note);
    return { exception_id: p.exception_id };
  },
};

/**
 * Offline conflicts: both versions are preserved. A supervisor checks the physical record and
 * approves the verified result. The server never picks "last write wins".
 */
export const conflictResolve: OpHandler<{ conflict_id: string; resolution: "keep_server" | "apply_client"; verification_note: string }> = {
  scope: "branch",
  permission: ["conflicts.resolve"],
  run(ctx, tx, p, fx) {
    const c = tx.get("SyncConflicts", p.conflict_id);
    if (!c) throw new AppError(404, "NOT_FOUND", "Conflict not found.", { retryable: false });
    if (c.status !== "open") throw new AppError(409, "ALREADY_RESOLVED", "This conflict is already resolved.", { retryable: false });
    if (p.resolution === "apply_client") {
      if (c.op_type !== "laundry.intake.submitRoom") throw new AppError(422, "UNSUPPORTED", "This conflict type can only keep the server record.", { retryable: false });
      const client = JSON.parse(str(c.client_value_json) || "{}") as { member_id?: string; count?: number; room?: string; floor_id?: string };
      const intake = intakeFor(tx, str(c.record_id), str(client.member_id));
      if (!intake) throw new AppError(409, "RECORD_GONE", "The server record no longer exists. Keep the server record instead.", { retryable: false });
      if (returnFor(tx, str(intake.intake_id))) throw new AppError(409, "RETURN_EXISTS", "The return is already recorded, so the intake cannot be changed.", { retryable: false });
      for (const [field, value] of [["count", client.count], ["room", client.room], ["floor_id", client.floor_id]] as const) {
        if (value !== undefined && str(value) !== str(intake[field])) {
          tx.insert("Corrections", { correction_id: newId("cor"), record_type: "LaundryIntake", record_id: str(intake.intake_id), field, original_value: str(intake[field]), corrected_value: str(value), reason: `Supervisor-verified offline conflict ${p.conflict_id}: ${p.verification_note}`, actor_id: ctx.actor.staffId, occurred_at: ctx.nowIso, operation_id: ctx.operationId });
        }
      }
      tx.update("LaundryIntake", str(intake.intake_id), { count: num(client.count) || num(intake.count), room: client.room ?? intake.room, floor_id: client.floor_id ?? intake.floor_id, updated_at: ctx.nowIso });
    }
    tx.update("SyncConflicts", p.conflict_id, { status: "resolved", resolution: p.resolution, verification_note: p.verification_note, resolved_by: ctx.actor.staffId, resolved_at: ctx.nowIso, updated_at: ctx.nowIso });
    fx.resolveNotifications(`conflict:${p.conflict_id}`);
    fx.audit("conflict.resolved", "SyncConflict", p.conflict_id, { status: "open" }, { status: "resolved", resolution: p.resolution }, p.verification_note);
    return { conflict_id: p.conflict_id, resolution: p.resolution };
  },
};

export const notificationResolve: OpHandler<{ notification_id: string }> = {
  scope: "branch",
  permission: ["exceptions.review"],
  run(ctx, tx, p, fx) {
    const n = tx.get("Notifications", p.notification_id);
    if (!n) throw new AppError(404, "NOT_FOUND", "Notification not found.", { retryable: false });
    if (n.status !== "open") return { notification_id: p.notification_id };
    tx.update("Notifications", p.notification_id, { status: "resolved", resolved_at: ctx.nowIso });
    fx.audit("notification.resolved", "Notification", p.notification_id, null, null);
    return { notification_id: p.notification_id };
  },
};
