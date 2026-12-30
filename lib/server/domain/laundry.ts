import { MAX_CLOTHES_PER_STUDENT, normaliseMemberId } from "@/lib/shared/validation";
import type { Rec, Tx } from "../db/store";
import { AppError } from "../errors";
import { newId } from "../ids";
import type { OpHandler } from "../ops/types";
import { num, pick, str } from "../ops/types";
import { activeStudent, assertCorrectable, requireMember } from "./common";

type Entry = { entry_id: string; member_id: string; count: number };
type RoomPayload = { cycle_id: string; floor_id: string; room: string; entries: Entry[] };

interface PendingEntry {
  entry_id: string;
  member_id: string;
  count: number;
  code: string;
  message: string;
  intake_id?: string;
  existing_count?: number;
}

const INTAKE_FIELDS = ["intake_id", "cycle_id", "member_id", "floor_id", "room", "count", "recorded_at", "recorded_by"];

function openCycle(tx: Tx, cycleId: string): Rec {
  const cycle = tx.get("LaundryCycles", cycleId);
  if (!cycle) throw new AppError(404, "CYCLE_NOT_FOUND", "That laundry cycle was not found.", { retryable: false });
  if (cycle.status !== "open") throw new AppError(409, "CYCLE_CLOSED", "That laundry cycle is closed. Choose an open cycle.", { retryable: false });
  return cycle;
}

function activeFloor(tx: Tx, floorId: string): Rec {
  const floor = tx.get("Floors", floorId);
  if (!floor || floor.status !== "active") throw new AppError(422, "FLOOR_NOT_FOUND", "Choose a floor from your branch.", { retryable: false });
  return floor;
}

export function intakeFor(tx: Pick<Tx, "find">, cycleId: string, memberId: string): Rec | undefined {
  return tx.find("LaundryIntake", (r) => r.cycle_id === cycleId && r.member_id === memberId && r.status === "active");
}

export function returnFor(tx: Pick<Tx, "find">, intakeId: string): Rec | undefined {
  return tx.find("LaundryReturns", (r) => r.intake_id === intakeId);
}

function validCount(value: unknown, min: number): number | null {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > MAX_CLOTHES_PER_STUDENT) return null;
  return n;
}

export const cycleOpen: OpHandler<{ label: string; collection_date: string; expected_return_date?: string; notes?: string }> = {
  scope: "branch",
  permission: ["laundry.cycle.manage"],
  run(ctx, tx, p, fx) {
    let expected = p.expected_return_date || "";
    if (!expected) {
      const hours = num(ctx.settings.laundry_turnaround_hours) || 48;
      const d = new Date(`${p.collection_date}T00:00:00Z`);
      d.setUTCHours(d.getUTCHours() + hours);
      expected = d.toISOString().slice(0, 10);
    }
    if (expected < p.collection_date) throw new AppError(422, "VALIDATION_ERROR", "The expected return date cannot be before the collection date.", { retryable: false });
    const rec = tx.insert("LaundryCycles", {
      cycle_id: newId("cyc"),
      label: p.label,
      collection_date: p.collection_date,
      expected_return_date: expected,
      status: "open",
      opened_at: ctx.nowIso,
      opened_by: ctx.actor.staffId,
      notes: p.notes ?? "",
      updated_at: ctx.nowIso,
    });
    fx.audit("laundry.cycle.opened", "LaundryCycle", str(rec.cycle_id), null, rec);
    return { cycle_id: rec.cycle_id };
  },
};

/** Outstanding = intake without an exactly matching return. Shared by close + reports. */
function outstandingForCycle(tx: Pick<Tx, "filter" | "find">, cycleId: string): Array<{ intake: Rec; returned: number | null }> {
  return tx
    .filter("LaundryIntake", (r) => r.cycle_id === cycleId && r.status === "active")
    .map((intake) => {
      const ret = tx.find("LaundryReturns", (r) => r.intake_id === intake.intake_id);
      return { intake, returned: ret ? num(ret.returned_count) : null };
    })
    .filter((x) => x.returned === null || (x.returned !== num(x.intake.count) && !tx.find("LostClothesReports", (r) => r.intake_id === x.intake.intake_id)));
}

export const cycleClose: OpHandler<{ cycle_id: string }> = {
  scope: "branch",
  permission: ["laundry.cycle.manage"],
  run(ctx, tx, p, fx) {
    const cycle = openCycle(tx, p.cycle_id);
    const openConflicts = tx.filter("SyncConflicts", (c) => c.status === "open" && c.record_type === "LaundryCycle" && c.record_id === p.cycle_id);
    if (openConflicts.length) {
      throw new AppError(409, "CYCLE_HAS_CONFLICTS", `This cycle has ${openConflicts.length} offline conflict(s) waiting for supervisor review.`, { retryable: false });
    }
    const outstanding = outstandingForCycle(tx, p.cycle_id);
    if (outstanding.length > 0) {
      throw new AppError(409, "CYCLE_OUTSTANDING", `This cycle cannot be closed: ${outstanding.length} student(s) do not have an exact return yet.`, {
        retryable: false,
        details: { outstanding: outstanding.slice(0, 50).map((o) => ({ member_id: o.intake.member_id, room: o.intake.room, intake: num(o.intake.count), returned: o.returned })) },
      });
    }
    const after = tx.update("LaundryCycles", p.cycle_id, { status: "closed", closed_at: ctx.nowIso, closed_by: ctx.actor.staffId, updated_at: ctx.nowIso });
    fx.audit("laundry.cycle.closed", "LaundryCycle", p.cycle_id, pick(cycle, ["status"]), pick(after, ["status", "closed_at"]));
    fx.resolveNotifications(`cycle-outstanding:${p.cycle_id}`);
    return { cycle_id: p.cycle_id, status: "closed" };
  },
};

export const intakeSubmitRoom: OpHandler<RoomPayload> = {
  scope: "branch",
  permission: ["laundry.intake"],
  run(ctx, tx, p, fx) {
    openCycle(tx, p.cycle_id);
    activeFloor(tx, p.floor_id);
    const sessionId = newId("lrs");
    const accepted: Array<{ entry_id: string; intake_id: string; member_id: string; count: number }> = [];
    const pending: PendingEntry[] = [];
    const conflicts: Array<{ entry_id: string; member_id: string; conflict_id: string }> = [];
    const seen = new Set<string>();

    for (const e of p.entries) {
      const memberId = normaliseMemberId(e.member_id);
      const count = validCount(e.count, 1);
      const base = { entry_id: e.entry_id, member_id: memberId ?? String(e.member_id), count: Number(e.count) };
      if (!memberId) {
        pending.push({ ...base, code: "INVALID_MEMBER_ID", message: "Member ID is not valid." });
        continue;
      }
      if (count === null) {
        pending.push({ ...base, code: "INVALID_COUNT", message: `Count must be a whole number from 1 to ${MAX_CLOTHES_PER_STUDENT}.` });
        continue;
      }
      const student = activeStudent(tx, memberId);
      if (!student) {
        pending.push({ ...base, code: "UNKNOWN_MEMBER", message: "No active student with this Member ID in your branch." });
        continue;
      }
      if (seen.has(memberId)) {
        pending.push({ ...base, code: "DUPLICATE_IN_BATCH", message: "This Member ID appears twice in this room batch." });
        continue;
      }
      seen.add(memberId);
      const existing = intakeFor(tx, p.cycle_id, memberId);
      if (existing) {
        const sameValue = num(existing.count) === count && str(existing.room) === p.room;
        if (ctx.origin === "offline") {
          if (sameValue) {
            accepted.push({ entry_id: e.entry_id, intake_id: str(existing.intake_id), member_id: memberId, count });
            continue;
          }
          // Two different records for one student: preserve both, a supervisor verifies.
          const conflictId = newId("cfl");
          tx.insert("SyncConflicts", {
            conflict_id: conflictId,
            operation_id: ctx.operationId,
            op_type: ctx.opType,
            record_type: "LaundryCycle",
            record_id: p.cycle_id,
            server_value_json: JSON.stringify(pick(existing, INTAKE_FIELDS)),
            client_value_json: JSON.stringify({ member_id: memberId, count, room: p.room, floor_id: p.floor_id, entered_by: ctx.actor.staffId, client_created_at: ctx.clientCreatedAt }),
            submitted_by: ctx.actor.staffId,
            client_created_at: ctx.clientCreatedAt,
            detected_at: ctx.nowIso,
            status: "open",
            updated_at: ctx.nowIso,
          });
          fx.notify({ audience: "conflicts.resolve", kind: "sync_conflict", title: "Offline entry needs checking", body: `Laundry intake for ${memberId}: ${existing.count} on record, ${count} entered offline. Check the physical record.`, recordType: "SyncConflict", recordId: conflictId, dedupeKey: `conflict:${conflictId}` });
          conflicts.push({ entry_id: e.entry_id, member_id: memberId, conflict_id: conflictId });
          continue;
        }
        pending.push({ ...base, code: "DUPLICATE_IN_CYCLE", message: "This student already has clothes recorded in this cycle.", intake_id: str(existing.intake_id), existing_count: num(existing.count) });
        continue;
      }
      const intake = tx.insert("LaundryIntake", {
        intake_id: newId("lin"),
        cycle_id: p.cycle_id,
        member_id: memberId,
        student_id: student.student_id,
        floor_id: p.floor_id,
        room: p.room,
        count,
        status: "active",
        session_id: sessionId,
        recorded_at: ctx.nowIso,
        recorded_by: ctx.actor.staffId,
        operation_id: ctx.operationId,
        updated_at: ctx.nowIso,
      });
      accepted.push({ entry_id: e.entry_id, intake_id: str(intake.intake_id), member_id: memberId, count });
    }

    const total = accepted.reduce((s, a) => s + a.count, 0);
    if (accepted.length || conflicts.length) {
      tx.insert("LaundryRoomSessions", {
        session_id: sessionId,
        cycle_id: p.cycle_id,
        mode: "intake",
        floor_id: p.floor_id,
        room: p.room,
        staff_id: ctx.actor.staffId,
        submitted_at: ctx.nowIso,
        entries_submitted: accepted.length,
        entries_pending: pending.length + conflicts.length,
        total_count: total,
        operation_id: ctx.operationId,
      });
      fx.audit("laundry.intake.room_confirmed", "LaundryRoomSession", sessionId, null, { room: p.room, floor_id: p.floor_id, students: accepted.length, total, pending: pending.length, conflicts: conflicts.length });
    }
    return { session_id: accepted.length || conflicts.length ? sessionId : null, accepted, pending, conflicts, total, __conflict: conflicts.length > 0 };
  },
};

export const returnSubmitRoom: OpHandler<RoomPayload> = {
  scope: "branch",
  permission: ["laundry.return"],
  run(ctx, tx, p, fx) {
    openCycle(tx, p.cycle_id);
    activeFloor(tx, p.floor_id);
    const sessionId = newId("lrs");
    const accepted: Array<{ entry_id: string; return_id: string; member_id: string; count: number }> = [];
    const pending: PendingEntry[] = [];
    const seen = new Set<string>();
    for (const e of p.entries) {
      const memberId = normaliseMemberId(e.member_id);
      const count = validCount(e.count, 0);
      const base = { entry_id: e.entry_id, member_id: memberId ?? String(e.member_id), count: Number(e.count) };
      if (!memberId) {
        pending.push({ ...base, code: "INVALID_MEMBER_ID", message: "Member ID is not valid." });
        continue;
      }
      if (count === null) {
        pending.push({ ...base, code: "INVALID_COUNT", message: "Enter the number of clothes physically returned." });
        continue;
      }
      if (seen.has(memberId)) {
        pending.push({ ...base, code: "DUPLICATE_IN_BATCH", message: "This Member ID appears twice in this room batch." });
        continue;
      }
      seen.add(memberId);
      const intake = intakeFor(tx, p.cycle_id, memberId);
      if (!intake) {
        pending.push({ ...base, code: "NO_INTAKE", message: "No clothes were recorded for this student in this cycle." });
        continue;
      }
      const existing = returnFor(tx, str(intake.intake_id));
      if (existing) {
        if (ctx.origin === "offline" && num(existing.returned_count) === count) {
          accepted.push({ entry_id: e.entry_id, return_id: str(existing.return_id), member_id: memberId, count });
        } else {
          pending.push({ ...base, code: "ALREADY_RETURNED", message: "The return for this student is already recorded." });
        }
        continue;
      }
      const expected = num(intake.count);
      // Confirmed rule: a return must equal the intake exactly. Never accept partial or excess.
      if (count < expected) {
        pending.push({ ...base, code: "RETURN_LOWER", message: "Fewer clothes than were received. Please recount.", intake_id: str(intake.intake_id) });
        continue;
      }
      if (count > expected) {
        pending.push({ ...base, code: "RETURN_HIGHER", message: "More clothes than were received. Please recount.", intake_id: str(intake.intake_id) });
        continue;
      }
      const ret = tx.insert("LaundryReturns", {
        return_id: newId("lrt"),
        intake_id: intake.intake_id,
        cycle_id: p.cycle_id,
        member_id: memberId,
        floor_id: p.floor_id,
        room: p.room,
        returned_count: count,
        session_id: sessionId,
        recorded_at: ctx.nowIso,
        recorded_by: ctx.actor.staffId,
        operation_id: ctx.operationId,
      });
      accepted.push({ entry_id: e.entry_id, return_id: str(ret.return_id), member_id: memberId, count });
    }
    const total = accepted.reduce((s, a) => s + a.count, 0);
    if (accepted.length) {
      tx.insert("LaundryRoomSessions", {
        session_id: sessionId,
        cycle_id: p.cycle_id,
        mode: "return",
        floor_id: p.floor_id,
        room: p.room,
        staff_id: ctx.actor.staffId,
        submitted_at: ctx.nowIso,
        entries_submitted: accepted.length,
        entries_pending: pending.length,
        total_count: total,
        operation_id: ctx.operationId,
      });
      fx.audit("laundry.return.room_confirmed", "LaundryRoomSession", sessionId, null, { room: p.room, students: accepted.length, total, pending: pending.length });
    }
    return { session_id: accepted.length ? sessionId : null, accepted, pending, total };
  },
};

export const intakeCorrect: OpHandler<{ intake_id: string; count?: number; member_id?: string; reason: string }> = {
  scope: "branch",
  permission: ["corrections.ordinary", "corrections.override"],
  run(ctx, tx, p, fx) {
    const intake = tx.get("LaundryIntake", p.intake_id);
    if (!intake || intake.status !== "active") throw new AppError(404, "NOT_FOUND", "That laundry entry was not found.", { retryable: false });
    openCycle(tx, str(intake.cycle_id));
    assertCorrectable(ctx, intake.recorded_at, intake.recorded_by);
    if (returnFor(tx, p.intake_id)) throw new AppError(409, "RETURN_EXISTS", "The return is already recorded for this entry, so it cannot be changed. Contact your supervisor.", { retryable: false });
    const patch: Rec = { updated_at: ctx.nowIso };
    const changes: Array<[string, unknown, unknown]> = [];
    if (p.count !== undefined && p.count !== num(intake.count)) {
      patch.count = p.count;
      changes.push(["count", intake.count, p.count]);
    }
    if (p.member_id && p.member_id !== intake.member_id) {
      const memberId = requireMember(p.member_id);
      const student = activeStudent(tx, memberId);
      if (!student) throw new AppError(422, "UNKNOWN_MEMBER", "No active student with that Member ID in your branch.", { retryable: false });
      if (intakeFor(tx, str(intake.cycle_id), memberId)) throw new AppError(409, "DUPLICATE_IN_CYCLE", "That student already has an entry in this cycle.", { retryable: false });
      patch.member_id = memberId;
      patch.student_id = student.student_id;
      changes.push(["member_id", intake.member_id, memberId]);
    }
    if (!changes.length) throw new AppError(422, "NO_CHANGE", "Nothing was changed.", { retryable: false });
    for (const [field, from, to] of changes) {
      tx.insert("Corrections", {
        correction_id: newId("cor"),
        record_type: "LaundryIntake",
        record_id: p.intake_id,
        field,
        original_value: str(from),
        corrected_value: str(to),
        reason: p.reason,
        actor_id: ctx.actor.staffId,
        occurred_at: ctx.nowIso,
        operation_id: ctx.operationId,
      });
    }
    const after = tx.update("LaundryIntake", p.intake_id, patch);
    fx.audit("laundry.intake.corrected", "LaundryIntake", p.intake_id, pick(intake, INTAKE_FIELDS), pick(after, INTAKE_FIELDS), p.reason);
    return { intake_id: p.intake_id, count: num(after.count), member_id: after.member_id };
  },
};

/**
 * Confirmed procedure when a return still differs after the recount: the person counting taps
 * Inform. The actual returned count is recorded and a lost-clothes report is kept in Google
 * Sheets (missing items, or extra items for the lost-and-found room) for 30 days. The student is
 * no longer outstanding, the supervisor sees the report, and it is proof in the student's history.
 */
export const lostReport: OpHandler<{ cycle_id: string; floor_id: string; room: string; member_id: string; returned_count: number; note?: string }> = {
  scope: "branch",
  permission: ["laundry.return"],
  run(ctx, tx, p, fx) {
    openCycle(tx, p.cycle_id);
    activeFloor(tx, p.floor_id);
    const intake = intakeFor(tx, p.cycle_id, p.member_id);
    if (!intake) throw new AppError(404, "NO_INTAKE", "No clothes were recorded for this student in this cycle.", { retryable: false });
    const existing = returnFor(tx, str(intake.intake_id));
    if (existing) {
      const prior = tx.find("LostClothesReports", (r) => r.intake_id === intake.intake_id);
      if (prior && ctx.origin === "offline" && num(existing.returned_count) === p.returned_count) return { report_id: prior.report_id, difference: num(prior.difference) };
      throw new AppError(409, "ALREADY_RETURNED", "The return for this student is already recorded.", { retryable: false });
    }
    const expected = num(intake.count);
    const difference = p.returned_count - expected;
    if (difference === 0) throw new AppError(422, "COUNT_MATCHES", "The count matches. Add it to the room normally instead of reporting.", { retryable: false });
    const days = num(ctx.settings.lost_clothes_days) || 30;
    const sessionId = newId("lrs");
    tx.insert("LaundryReturns", { return_id: newId("lrt"), intake_id: intake.intake_id, cycle_id: p.cycle_id, member_id: p.member_id, floor_id: p.floor_id, room: p.room, returned_count: p.returned_count, session_id: sessionId, recorded_at: ctx.nowIso, recorded_by: ctx.actor.staffId, operation_id: ctx.operationId });
    const reportId = newId("lcr");
    tx.insert("LostClothesReports", {
      report_id: reportId,
      cycle_id: p.cycle_id,
      intake_id: intake.intake_id,
      member_id: p.member_id,
      floor_id: p.floor_id,
      room: p.room,
      intake_count: expected,
      returned_count: p.returned_count,
      difference,
      kind: difference < 0 ? "missing" : "extra",
      status: "open",
      reported_at: ctx.nowIso,
      reported_by: ctx.actor.staffId,
      expires_at: new Date(ctx.now + days * 86400000).toISOString(),
      operation_id: ctx.operationId,
      updated_at: ctx.nowIso,
    });
    fx.notify({
      audience: "laundry.cycle.manage",
      kind: "lost_clothes",
      title: difference < 0 ? `${p.member_id} is missing ${-difference} item(s)` : `${difference} extra item(s) with ${p.member_id}'s laundry`,
      body: `Room ${p.room}. Recorded ${expected}, returned ${p.returned_count}. Check the lost-and-found room.`,
      recordType: "LostClothesReport",
      recordId: reportId,
      dedupeKey: `lost:${reportId}`,
    });
    fx.audit("laundry.lost.reported", "LostClothesReport", reportId, null, { member_id: p.member_id, intake: expected, returned: p.returned_count, difference }, p.note);
    return { report_id: reportId, difference };
  },
};

/** Clothes found in the lost-and-found room and taken by the student (any counter may record it). */
export const lostResolve: OpHandler<{ report_id: string; note: string }> = {
  scope: "branch",
  permission: ["laundry.return", "laundry.cycle.manage"],
  run(ctx, tx, p, fx) {
    const r = tx.get("LostClothesReports", p.report_id);
    if (!r) throw new AppError(404, "NOT_FOUND", "Report not found.", { retryable: false });
    if (r.status !== "open") throw new AppError(409, "REPORT_CLOSED", "This report is already closed.", { retryable: false });
    tx.update("LostClothesReports", p.report_id, { status: "found", resolved_at: ctx.nowIso, resolved_by: ctx.actor.staffId, resolution_note: p.note, updated_at: ctx.nowIso });
    fx.resolveNotifications(`lost:${p.report_id}`);
    fx.audit("laundry.lost.found", "LostClothesReport", p.report_id, { status: "open" }, { status: "found" }, p.note);
    return { report_id: p.report_id, status: "found" };
  },
};
