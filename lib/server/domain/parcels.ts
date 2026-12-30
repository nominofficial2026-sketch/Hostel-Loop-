import { computeAvailableFrom, localDateKey, parseClock, zonedParts } from "@/lib/shared/time";
import { parcelStage } from "@/lib/shared/parcel-status";
import type { Rec, Tx } from "../db/store";
import { AppError } from "../errors";
import { newId } from "../ids";
import type { Effects, OpContext, OpHandler } from "../ops/types";
import { num, pick, str } from "../ops/types";
import { activeStudent, assertCorrectable, listOf } from "./common";
import { actorFromStaff } from "../auth/actor";

const PARCEL_FIELDS = ["parcel_id", "recipient_member_id", "status", "available_from", "batch_id", "holder_staff_id", "handover_id"];

function custody(ctx: OpContext, tx: Tx, e: { parcelId: string; type: string; from: string; to: string; fromStaff?: string; toStaff?: string; member?: string; ref?: string; note?: string }): void {
  tx.insert("ParcelCustodyEvents", {
    event_id: newId("cus"),
    parcel_id: e.parcelId,
    event_type: e.type,
    from_location: e.from,
    to_location: e.to,
    from_staff: e.fromStaff ?? "",
    to_staff: e.toStaff ?? "",
    recipient_member_id: e.member ?? "",
    reference_id: e.ref ?? "",
    occurred_at: ctx.nowIso,
    recorded_by: ctx.actor.staffId,
    operation_id: ctx.operationId,
    note: e.note ?? "",
  });
}

function parcelsByIds(tx: Tx, ids: string[]): Rec[] {
  const unique = [...new Set(ids)];
  if (unique.length !== ids.length) throw new AppError(422, "DUPLICATE_PARCEL", "A parcel was listed twice.", { retryable: false });
  return unique.map((id) => {
    const p = tx.get("Parcels", id);
    if (!p) throw new AppError(404, "PARCEL_NOT_FOUND", `Parcel ${id} was not found in this branch.`, { retryable: false });
    return p;
  });
}

export function scheduleFor(ctx: Pick<OpContext, "settings" | "timeZone">) {
  return {
    transferCutoff: parseClock(ctx.settings.parcel_transfer_cutoff),
    collectionStart: parseClock(ctx.settings.parcel_collection_start),
    collectionEnd: parseClock(ctx.settings.parcel_collection_end),
    timeZone: ctx.timeZone,
  };
}

/** Human-readable, unique per branch: <CODE>-<YYMMDD>-<NNN>. Assigned only by the server. */
function nextParcelId(ctx: OpContext, tx: Tx): string {
  const p = zonedParts(ctx.now, ctx.timeZone);
  const prefix = `${ctx.branchCode}-${String(p.year).slice(2)}${String(p.month).padStart(2, "0")}${String(p.day).padStart(2, "0")}-`;
  let max = 0;
  for (const r of tx.all("Parcels")) {
    const id = str(r.parcel_id);
    if (id.startsWith(prefix)) max = Math.max(max, Number(id.slice(prefix.length)) || 0);
  }
  return `${prefix}${String(max + 1).padStart(3, "0")}`;
}

/**
 * Batches are numbered from 1 each day. A batch is sealed the moment it is made: its parcels are
 * fixed, and anything that arrives afterwards waits at the gate for the next number.
 */
export function nextBatchNo(batches: Rec[], now: number, timeZone: string): number {
  const today = localDateKey(now, timeZone);
  return 1 + batches.filter((b) => localDateKey(str(b.created_at), timeZone) === today).reduce((max, b) => Math.max(max, num(b.batch_no)), 0);
}

function awaitingTransferNotice(fx: Effects, count: number): void {
  fx.notify({ audience: "parcel.batch.create", kind: "parcels_awaiting_transfer", title: "Parcels waiting at the gate", body: `${count} parcel(s) are waiting for transfer to the parcel room.`, dedupeKey: "parcels-awaiting-transfer" });
}

export const register: OpHandler<{ member_id?: string; unidentified?: boolean; label_text?: string; photo_ref?: string; photo_missing?: boolean; gate_location: string; client_received_at?: string }> = {
  scope: "branch",
  permission: ["parcel.register"],
  run(ctx, tx, p, fx) {
    // Confirmed: if the camera fails the parcel is registered as "photo needed"; it cannot be
    // handed to the student until someone adds the photo.
    const photoRef = p.photo_ref ?? "";
    if (photoRef && !/^(local|drive):[A-Za-z0-9_-]{10,200}$/.test(photoRef)) {
      throw new AppError(422, "PHOTO_REQUIRED", "The photo could not be attached. Take it again.", { retryable: false });
    }
    if (!photoRef && !p.photo_missing) throw new AppError(422, "PHOTO_REQUIRED", "Take a photo of the whole package first.", { retryable: false });
    // Confirmed: a parcel whose Member ID cannot be identified is registered as UNIDENTIFIED
    // (photo + label text) and is never collectable until a supervisor assigns the Member ID.
    const unidentified = !!p.unidentified;
    const student = unidentified ? undefined : activeStudent(tx, p.member_id ?? "");
    if (!unidentified && !student) {
      throw new AppError(422, "UNKNOWN_MEMBER", "No active student with this Member ID. Check the label again, or register it as unidentified.", { retryable: false });
    }
    const memberId = unidentified ? "" : (p.member_id ?? "");
    if (photoRef && tx.find("Parcels", (r) => r.photo_ref === photoRef)) {
      throw new AppError(409, "PHOTO_ALREADY_USED", "This photo is already attached to another parcel. Take a new photo of this package.", { retryable: false });
    }
    const parcelId = nextParcelId(ctx, tx);
    const rec = tx.insert("Parcels", {
      parcel_id: parcelId,
      recipient_member_id: memberId,
      student_id: student?.student_id ?? "",
      label_text: p.label_text ?? "",
      gate_location: p.gate_location,
      received_at: ctx.nowIso,
      received_by: ctx.actor.staffId,
      photo_ref: photoRef,
      status: "at_gate",
      origin: ctx.origin,
      operation_id: ctx.operationId,
      updated_at: ctx.nowIso,
    });
    custody(ctx, tx, { parcelId, type: unidentified ? "registered_unidentified" : "registered", from: "courier", to: `gate:${p.gate_location}`, toStaff: ctx.actor.staffId, member: memberId, note: [unidentified ? `Label: ${p.label_text}` : "", ctx.origin === "offline" ? `Captured offline at ${p.client_received_at ?? ctx.clientCreatedAt}` : ""].filter(Boolean).join(" · ") });
    if (unidentified) fx.notify({ audience: "exceptions.review", kind: "parcel_unidentified", title: "Unidentified parcel at the gate", body: `${parcelId}: label reads "${p.label_text}". Assign the correct Member ID.`, recordType: "Parcel", recordId: parcelId, dedupeKey: `unidentified:${parcelId}` });
    fx.audit("parcel.registered", "Parcel", parcelId, null, pick(rec, PARCEL_FIELDS));
    awaitingTransferNotice(fx, tx.filter("Parcels", (r) => r.status === "at_gate").length);
    return { parcel_id: parcelId, status: "at_gate", received_at: ctx.nowIso, recipient_member_id: memberId, display_name: student?.display_name ?? "", unidentified };
  },
};

export const correct: OpHandler<{ parcel_id: string; member_id: string; reason: string }> = {
  scope: "branch",
  permission: ["corrections.ordinary", "corrections.override"],
  run(ctx, tx, p, fx) {
    const parcel = tx.get("Parcels", p.parcel_id);
    if (!parcel) throw new AppError(404, "PARCEL_NOT_FOUND", "Parcel not found.", { retryable: false });
    if (parcel.status !== "at_gate") throw new AppError(409, "CUSTODY_STARTED", "This parcel has already moved on from the gate. Its record cannot be edited. Contact your supervisor.", { retryable: false });
    assertCorrectable(ctx, parcel.received_at, parcel.received_by);
    if (p.member_id === parcel.recipient_member_id) throw new AppError(422, "NO_CHANGE", "Nothing was changed.", { retryable: false });
    const student = activeStudent(tx, p.member_id);
    if (!student) throw new AppError(422, "UNKNOWN_MEMBER", "No active student with that Member ID.", { retryable: false });
    tx.insert("Corrections", { correction_id: newId("cor"), record_type: "Parcel", record_id: p.parcel_id, field: "recipient_member_id", original_value: str(parcel.recipient_member_id), corrected_value: p.member_id, reason: p.reason, actor_id: ctx.actor.staffId, occurred_at: ctx.nowIso, operation_id: ctx.operationId });
    const after = tx.update("Parcels", p.parcel_id, { recipient_member_id: p.member_id, student_id: student.student_id, updated_at: ctx.nowIso });
    custody(ctx, tx, { parcelId: p.parcel_id, type: "recipient_corrected", from: str(parcel.recipient_member_id), to: p.member_id, member: p.member_id, note: p.reason });
    fx.audit("parcel.recipient_corrected", "Parcel", p.parcel_id, pick(parcel, PARCEL_FIELDS), pick(after, PARCEL_FIELDS), p.reason);
    return { parcel_id: p.parcel_id, recipient_member_id: p.member_id };
  },
};

export const batchCreate: OpHandler<{ parcel_ids: string[]; outgoing_count: number; carrier_staff_id: string; note?: string }> = {
  scope: "branch",
  permission: ["parcel.batch.create"],
  run(ctx, tx, p, fx) {
    const parcels = parcelsByIds(tx, p.parcel_ids);
    const notAtGate = parcels.filter((x) => x.status !== "at_gate");
    if (notAtGate.length) throw new AppError(409, "NOT_AT_GATE", `${notAtGate.map((x) => x.parcel_id).join(", ")} is no longer waiting at the gate.`, { retryable: false });
    if (p.outgoing_count !== parcels.length) {
      throw new AppError(422, "COUNT_MISMATCH", `You selected ${parcels.length} parcel record(s) but counted ${p.outgoing_count} package(s). Check the packages before sending.`, { retryable: false });
    }
    const row = ctx.runtime.central.get("Staff", p.carrier_staff_id);
    const carrier = row ? actorFromStaff(ctx.runtime, row) : null;
    if (!carrier || carrier.branchId !== ctx.branchId || !carrier.permissions.has("parcel.batch.carry")) {
      throw new AppError(422, "INVALID_CARRIER", "Choose the warden who is taking the parcels.", { retryable: false });
    }
    const batchId = newId("bat");
    const batchNo = nextBatchNo(tx.all("ParcelBatches"), ctx.now, ctx.timeZone);
    tx.insert("ParcelBatches", {
      batch_id: batchId,
      origin_location: "gate",
      destination: "parcel_room",
      parcel_ids: parcels.map((x) => x.parcel_id).join(","),
      outgoing_count: p.outgoing_count,
      created_at: ctx.nowIso,
      created_by: ctx.actor.staffId,
      status: "pending",
      carrier_staff: p.carrier_staff_id,
      batch_no: batchNo,
      attempts: 0,
      note: p.note ?? "",
      updated_at: ctx.nowIso,
    });
    for (const parcel of parcels) {
      tx.update("Parcels", str(parcel.parcel_id), { status: "in_transit", batch_id: batchId, updated_at: ctx.nowIso });
      custody(ctx, tx, { parcelId: str(parcel.parcel_id), type: "batched", from: "gate", to: "in_transit", fromStaff: ctx.actor.staffId, toStaff: p.carrier_staff_id, ref: batchId });
    }
    fx.audit("parcel.batch.created", "ParcelBatch", batchId, null, { parcel_ids: p.parcel_ids, outgoing_count: p.outgoing_count, carrier_staff: p.carrier_staff_id, batch_no: batchNo });
    fx.notify({ audience: `staff:${p.carrier_staff_id}`, kind: "batch_to_carry", title: "Parcels to take from the gate", body: `${ctx.actor.name} has parcels for you. Count them and confirm.`, recordType: "ParcelBatch", recordId: batchId, dedupeKey: `carry:${batchId}` });
    const remaining = tx.filter("Parcels", (r) => r.status === "at_gate").length;
    if (remaining === 0) fx.resolveNotifications("parcels-awaiting-transfer");
    return { batch_id: batchId, batch_no: batchNo, count: p.outgoing_count };
  },
};

/** The warden counts at the gate and confirms taking the parcels. From here the warden is responsible for them. */
export const batchCarry: OpHandler<{ batch_id: string; count: number }> = {
  scope: "branch",
  permission: ["parcel.batch.carry"],
  run(ctx, tx, p, fx) {
    const batch = tx.get("ParcelBatches", p.batch_id);
    if (!batch) throw new AppError(404, "BATCH_NOT_FOUND", "Batch not found.", { retryable: false });
    if (batch.carrier_staff !== ctx.actor.staffId) throw new AppError(403, "NOT_CARRIER", "These parcels were given to someone else.", { retryable: false });
    if (batch.status !== "pending") throw new AppError(409, "BATCH_CLOSED", "These parcels are no longer waiting at the gate.", { retryable: false });
    if (p.count !== num(batch.outgoing_count)) {
      // Both people are still at the gate, so they simply count again; nothing moves until it matches.
      tx.update("ParcelBatches", p.batch_id, { attempts: num(batch.attempts) + 1, updated_at: ctx.nowIso });
      fx.audit("parcel.batch.count_mismatch", "ParcelBatch", p.batch_id, null, { at: "gate", counted: p.count });
      return { batch_id: p.batch_id, status: "mismatch" };
    }
    tx.update("ParcelBatches", p.batch_id, { status: "carried", carried_at: ctx.nowIso, updated_at: ctx.nowIso });
    for (const id of listOf(batch.parcel_ids)) custody(ctx, tx, { parcelId: id, type: "carried", from: "gate", to: `staff:${ctx.actor.staffId}`, fromStaff: str(batch.created_by), toStaff: ctx.actor.staffId, ref: p.batch_id });
    fx.resolveNotifications(`carry:${p.batch_id}`);
    fx.notify({ audience: "parcel.batch.accept", kind: "batch_waiting", title: "Parcels on the way", body: `${ctx.actor.name} is bringing parcels from the gate. Count them in the parcel room.`, recordType: "ParcelBatch", recordId: p.batch_id, dedupeKey: `batch:${p.batch_id}` });
    fx.audit("parcel.batch.carried", "ParcelBatch", p.batch_id, { status: "pending" }, { status: "carried" });
    return { batch_id: p.batch_id, status: "carried", count: p.count };
  },
};

export const batchCancel: OpHandler<{ batch_id: string; reason: string }> = {
  scope: "branch",
  permission: ["parcel.batch.create", "exceptions.review"],
  run(ctx, tx, p, fx) {
    const batch = tx.get("ParcelBatches", p.batch_id);
    if (!batch) throw new AppError(404, "BATCH_NOT_FOUND", "Batch not found.", { retryable: false });
    if (batch.status !== "pending") throw new AppError(409, "BATCH_NOT_CANCELLABLE", "Only a batch that has not been counted by the parcel room can be cancelled.", { retryable: false });
    if (batch.created_by !== ctx.actor.staffId && !ctx.actor.permissions.has("exceptions.review")) throw new AppError(403, "FORBIDDEN", "Only the sender or a supervisor can cancel this batch.", { retryable: false });
    tx.update("ParcelBatches", p.batch_id, { status: "cancelled", note: p.reason, updated_at: ctx.nowIso });
    for (const id of listOf(batch.parcel_ids)) {
      tx.update("Parcels", id, { status: "at_gate", batch_id: "", updated_at: ctx.nowIso });
      custody(ctx, tx, { parcelId: id, type: "batch_cancelled", from: "in_transit", to: "gate", ref: p.batch_id, note: p.reason });
    }
    fx.resolveNotifications(`batch:${p.batch_id}`);
    fx.resolveNotifications(`carry:${p.batch_id}`);
    fx.audit("parcel.batch.cancelled", "ParcelBatch", p.batch_id, { status: batch.status }, { status: "cancelled" }, p.reason);
    awaitingTransferNotice(fx, tx.filter("Parcels", (r) => r.status === "at_gate").length);
    return { batch_id: p.batch_id, status: "cancelled" };
  },
};

export const batchAccept: OpHandler<{ batch_id: string; receiving_count: number }> = {
  scope: "branch",
  permission: ["parcel.batch.accept"],
  run(ctx, tx, p, fx) {
    const batch = tx.get("ParcelBatches", p.batch_id);
    if (!batch) throw new AppError(404, "BATCH_NOT_FOUND", "Batch not found.", { retryable: false });
    // Batches made before wardens confirmed at the gate have no carrier and may still be received.
    if (batch.status === "pending" && str(batch.carrier_staff)) throw new AppError(409, "NOT_TAKEN_YET", "The warden has not confirmed taking these parcels from the gate yet.", { retryable: false });
    if (!["pending", "carried", "discrepancy"].includes(str(batch.status))) throw new AppError(409, "BATCH_CLOSED", "This batch is no longer waiting for acceptance.", { retryable: false });
    const ids = listOf(batch.parcel_ids);
    const expected = num(batch.outgoing_count);
    if (p.receiving_count !== expected || ids.length !== expected) {
      // Confirmed rule: an inconsistent batch is never accepted or silently adjusted.
      tx.update("ParcelBatches", p.batch_id, { status: "discrepancy", receiving_count: p.receiving_count, attempts: num(batch.attempts) + 1, updated_at: ctx.nowIso });
      const excId = fx.raiseException({ kind: "batch_count_mismatch", recordType: "ParcelBatch", recordId: p.batch_id, summary: `Batch count mismatch: sent ${expected}, counted ${p.receiving_count}.`, detail: { sent: expected, counted: p.receiving_count, attempts: num(batch.attempts) + 1, counted_by: ctx.actor.staffId } });
      fx.notify({ audience: "exceptions.review", kind: "batch_mismatch", title: "Parcel batch count does not match", body: `Sent ${expected}, counted ${p.receiving_count}. The batch stays pending until it is resolved.`, recordType: "ParcelBatch", recordId: p.batch_id, dedupeKey: `exception:${excId}` });
      fx.audit("parcel.batch.count_mismatch", "ParcelBatch", p.batch_id, { status: batch.status }, { status: "discrepancy", receiving_count: p.receiving_count });
      return { batch_id: p.batch_id, status: "discrepancy", expected_hidden: true };
    }
    const schedule = scheduleFor(ctx);
    let ready = 0;
    for (const id of ids) {
      const parcel = tx.get("Parcels", id);
      if (!parcel || parcel.status !== "in_transit" || parcel.batch_id !== p.batch_id) throw new AppError(409, "BATCH_STATE", `Parcel ${id} is not in this batch any more. Contact your supervisor.`, { retryable: false });
      const availableFrom = computeAvailableFrom({ receivedAt: Date.parse(str(parcel.received_at)), acceptedAt: ctx.now, schedule });
      const after = tx.update("Parcels", id, { status: "in_room", available_from: availableFrom === null ? "" : new Date(availableFrom).toISOString(), updated_at: ctx.nowIso });
      if (parcelStage(after, ctx.now) === "ready") ready += 1;
      custody(ctx, tx, { parcelId: id, type: "transfer_accepted", from: "in_transit", to: "parcel_room", fromStaff: str(batch.carrier_staff) || str(batch.created_by), toStaff: ctx.actor.staffId, ref: p.batch_id });
    }
    tx.update("ParcelBatches", p.batch_id, { status: "accepted", receiving_count: p.receiving_count, received_at: ctx.nowIso, received_by: ctx.actor.staffId, updated_at: ctx.nowIso });
    for (const exc of tx.filter("Exceptions", (e) => e.record_id === p.batch_id && e.status !== "resolved")) {
      tx.update("Exceptions", str(exc.exception_id), { status: "resolved", note: `${str(exc.note)} Recounted and accepted ${ctx.nowIso}.`.trim(), updated_at: ctx.nowIso });
      fx.resolveNotifications(`exception:${exc.exception_id}`);
    }
    fx.resolveNotifications(`batch:${p.batch_id}`);
    fx.audit("parcel.batch.accepted", "ParcelBatch", p.batch_id, { status: batch.status }, { status: "accepted", receiving_count: p.receiving_count });
    if (schedule.collectionStart === null) {
      fx.notify({ audience: "exceptions.review", kind: "schedule_missing", title: "Collection window not configured", body: "Parcels in the room need a supervisor to release them, because the branch collection window is not set.", dedupeKey: "schedule-missing" });
    }
    return { batch_id: p.batch_id, status: "accepted", accepted: ids.length, ready_now: ready };
  },
};

export const release: OpHandler<{ parcel_ids: string[]; reason: string }> = {
  scope: "branch",
  permission: ["exceptions.review"],
  run(ctx, tx, p, fx) {
    const parcels = parcelsByIds(tx, p.parcel_ids);
    for (const parcel of parcels) {
      if (parcel.status !== "in_room" || str(parcel.available_from)) throw new AppError(409, "NOT_RELEASABLE", `Parcel ${parcel.parcel_id} does not need a manual release.`, { retryable: false });
      tx.update("Parcels", str(parcel.parcel_id), { available_from: ctx.nowIso, updated_at: ctx.nowIso });
      custody(ctx, tx, { parcelId: str(parcel.parcel_id), type: "released_for_collection", from: "parcel_room", to: "parcel_room", note: p.reason });
      fx.audit("parcel.released", "Parcel", str(parcel.parcel_id), { available_from: "" }, { available_from: ctx.nowIso }, p.reason);
    }
    return { released: parcels.length };
  },
};

export const collect: OpHandler<{ member_id: string; parcel_ids: string[] }> = {
  scope: "branch",
  permission: ["parcel.collect"],
  run(ctx, tx, p, fx) {
    const parcels = parcelsByIds(tx, p.parcel_ids);
    const problems: string[] = [];
    for (const parcel of parcels) {
      if (parcel.recipient_member_id !== p.member_id) problems.push(`${parcel.parcel_id} belongs to a different Member ID`);
      else if (!str(parcel.photo_ref)) problems.push(`${parcel.parcel_id} needs a photo first`);
      else if (parcelStage(parcel, ctx.now) !== "ready") problems.push(`${parcel.parcel_id} is not ready for collection`);
    }
    if (problems.length) throw new AppError(409, "NOT_COLLECTABLE", `Nothing was handed over: ${problems.join("; ")}.`, { retryable: false });
    const collectionId = newId("col");
    tx.insert("ParcelCollections", { collection_id: collectionId, member_id: p.member_id, parcel_ids: parcels.map((x) => x.parcel_id).join(","), parcel_count: parcels.length, collected_at: ctx.nowIso, staff_id: ctx.actor.staffId, operation_id: ctx.operationId });
    for (const parcel of parcels) {
      const id = str(parcel.parcel_id);
      tx.update("Parcels", id, { status: "collected", collected_at: ctx.nowIso, collected_by: ctx.actor.staffId, collection_id: collectionId, updated_at: ctx.nowIso });
      custody(ctx, tx, { parcelId: id, type: "collected", from: "parcel_room", to: `student:${p.member_id}`, fromStaff: ctx.actor.staffId, member: p.member_id, ref: collectionId });
    }
    fx.audit("parcel.collected", "ParcelCollection", collectionId, null, { member_id: p.member_id, parcel_ids: p.parcel_ids });
    return { collection_id: collectionId, collected: parcels.map((x) => x.parcel_id), collected_at: ctx.nowIso };
  },
};

export const handoverCreate: OpHandler<{ parcel_ids: string[]; to_staff_id: string; note?: string }> = {
  scope: "branch",
  permission: ["parcel.handover"],
  run(ctx, tx, p, fx) {
    const target = ctx.runtime.central.get("Staff", p.to_staff_id);
    const targetActor = target ? actorFromStaff(ctx.runtime, target) : null;
    if (!targetActor || targetActor.branchId !== ctx.branchId || !targetActor.permissions.has("parcel.handover.receive")) {
      throw new AppError(422, "INVALID_RECIPIENT_STAFF", "Choose an active staff member of this branch who can receive parcels.", { retryable: false });
    }
    if (p.to_staff_id === ctx.actor.staffId) throw new AppError(422, "SELF_HANDOVER", "You cannot hand parcels over to yourself.", { retryable: false });
    const parcels = parcelsByIds(tx, p.parcel_ids);
    const bad = parcels.filter((x) => x.status !== "in_room");
    if (bad.length) throw new AppError(409, "NOT_IN_ROOM", `${bad.map((x) => x.parcel_id).join(", ")} is not in the parcel room.`, { retryable: false });
    const needsAcceptance = ctx.settings.staff_handover_requires_acceptance !== "false";
    const handoverId = newId("hov");
    tx.insert("StaffHandovers", { handover_id: handoverId, parcel_ids: parcels.map((x) => x.parcel_id).join(","), from_staff: ctx.actor.staffId, to_staff: p.to_staff_id, status: needsAcceptance ? "pending" : "accepted", created_at: ctx.nowIso, accepted_at: needsAcceptance ? "" : ctx.nowIso, accepted_by: needsAcceptance ? "" : p.to_staff_id, note: p.note ?? "", updated_at: ctx.nowIso });
    for (const parcel of parcels) {
      const id = str(parcel.parcel_id);
      tx.update("Parcels", id, { status: needsAcceptance ? "handover_pending" : "with_staff", handover_id: handoverId, holder_staff_id: needsAcceptance ? "" : p.to_staff_id, updated_at: ctx.nowIso });
      custody(ctx, tx, { parcelId: id, type: needsAcceptance ? "handover_started" : "handover_completed", from: "parcel_room", to: `staff:${p.to_staff_id}`, fromStaff: ctx.actor.staffId, toStaff: p.to_staff_id, ref: handoverId, note: p.note });
    }
    fx.notify({ audience: `staff:${p.to_staff_id}`, kind: "handover", title: "Parcels handed to you", body: `${ctx.actor.name} gave you ${parcels.length} parcel(s): ${parcels.map((x) => x.parcel_id).join(", ")}.${needsAcceptance ? " Please accept them." : ""}`, recordType: "StaffHandover", recordId: handoverId, dedupeKey: `handover:${handoverId}` });
    fx.audit("parcel.handover.created", "StaffHandover", handoverId, null, { parcel_ids: p.parcel_ids, to_staff: p.to_staff_id, status: needsAcceptance ? "pending" : "accepted" });
    return { handover_id: handoverId, status: needsAcceptance ? "pending" : "accepted" };
  },
};

function pendingHandover(ctx: OpContext, tx: Tx, handoverId: string): Rec {
  const h = tx.get("StaffHandovers", handoverId);
  if (!h) throw new AppError(404, "HANDOVER_NOT_FOUND", "Handover not found.", { retryable: false });
  if (h.status !== "pending") throw new AppError(409, "HANDOVER_CLOSED", "This handover is no longer waiting.", { retryable: false });
  if (h.to_staff !== ctx.actor.staffId) throw new AppError(403, "NOT_RECIPIENT", "Only the staff member receiving these parcels can respond.", { retryable: false });
  return h;
}

export const handoverAccept: OpHandler<{ handover_id: string }> = {
  scope: "branch",
  permission: ["parcel.handover.receive"],
  run(ctx, tx, p, fx) {
    const h = pendingHandover(ctx, tx, p.handover_id);
    tx.update("StaffHandovers", p.handover_id, { status: "accepted", accepted_at: ctx.nowIso, accepted_by: ctx.actor.staffId, updated_at: ctx.nowIso });
    for (const id of listOf(h.parcel_ids)) {
      tx.update("Parcels", id, { status: "with_staff", holder_staff_id: ctx.actor.staffId, updated_at: ctx.nowIso });
      custody(ctx, tx, { parcelId: id, type: "handover_accepted", from: "parcel_room", to: `staff:${ctx.actor.staffId}`, fromStaff: str(h.from_staff), toStaff: ctx.actor.staffId, ref: p.handover_id });
    }
    fx.resolveNotifications(`handover:${p.handover_id}`);
    fx.audit("parcel.handover.accepted", "StaffHandover", p.handover_id, { status: "pending" }, { status: "accepted" });
    return { handover_id: p.handover_id, status: "accepted" };
  },
};

export const handoverDecline: OpHandler<{ handover_id: string; reason: string }> = {
  scope: "branch",
  permission: ["parcel.handover.receive"],
  run(ctx, tx, p, fx) {
    const h = pendingHandover(ctx, tx, p.handover_id);
    tx.update("StaffHandovers", p.handover_id, { status: "declined", note: `${str(h.note)} Declined: ${p.reason}`.trim(), updated_at: ctx.nowIso });
    for (const id of listOf(h.parcel_ids)) {
      tx.update("Parcels", id, { status: "in_room", handover_id: "", updated_at: ctx.nowIso });
      custody(ctx, tx, { parcelId: id, type: "handover_declined", from: `staff:${ctx.actor.staffId}`, to: "parcel_room", fromStaff: ctx.actor.staffId, toStaff: str(h.from_staff), ref: p.handover_id, note: p.reason });
    }
    fx.resolveNotifications(`handover:${p.handover_id}`);
    fx.audit("parcel.handover.declined", "StaffHandover", p.handover_id, { status: "pending" }, { status: "declined" }, p.reason);
    return { handover_id: p.handover_id, status: "declined" };
  },
};

export const handoverReturn: OpHandler<{ parcel_ids: string[]; note?: string }> = {
  scope: "branch",
  permission: ["parcel.handover"],
  run(ctx, tx, p, fx) {
    const parcels = parcelsByIds(tx, p.parcel_ids);
    const bad = parcels.filter((x) => x.status !== "with_staff");
    if (bad.length) throw new AppError(409, "NOT_WITH_STAFF", `${bad.map((x) => x.parcel_id).join(", ")} is not held by staff.`, { retryable: false });
    for (const parcel of parcels) {
      const id = str(parcel.parcel_id);
      tx.update("Parcels", id, { status: "in_room", holder_staff_id: "", handover_id: "", updated_at: ctx.nowIso });
      custody(ctx, tx, { parcelId: id, type: "returned_to_room", from: `staff:${parcel.holder_staff_id}`, to: "parcel_room", fromStaff: str(parcel.holder_staff_id), toStaff: ctx.actor.staffId, note: p.note });
    }
    fx.audit("parcel.handover.returned", "Parcel", parcels.map((x) => x.parcel_id).join(","), null, { status: "in_room" }, p.note);
    return { returned: parcels.length };
  },
};

/** Supervisor assigns the verified Member ID to an unidentified parcel. Recorded as a custody event. */
export const assign: OpHandler<{ parcel_id: string; member_id: string; note: string }> = {
  scope: "branch",
  permission: ["exceptions.review"],
  run(ctx, tx, p, fx) {
    const parcel = tx.get("Parcels", p.parcel_id);
    if (!parcel) throw new AppError(404, "PARCEL_NOT_FOUND", "Parcel not found.", { retryable: false });
    if (str(parcel.recipient_member_id)) throw new AppError(409, "ALREADY_IDENTIFIED", "This parcel already has a recipient. Use a correction instead.", { retryable: false });
    if (parcel.status === "collected") throw new AppError(409, "PARCEL_CLOSED", "This parcel is already collected.", { retryable: false });
    const student = activeStudent(tx, p.member_id);
    if (!student) throw new AppError(422, "UNKNOWN_MEMBER", "No active student with that Member ID.", { retryable: false });
    const after = tx.update("Parcels", p.parcel_id, { recipient_member_id: p.member_id, student_id: student.student_id, updated_at: ctx.nowIso });
    custody(ctx, tx, { parcelId: p.parcel_id, type: "recipient_assigned", from: "unidentified", to: p.member_id, member: p.member_id, note: p.note });
    fx.resolveNotifications(`unidentified:${p.parcel_id}`);
    fx.audit("parcel.recipient_assigned", "Parcel", p.parcel_id, pick(parcel, PARCEL_FIELDS), pick(after, PARCEL_FIELDS), p.note);
    return { parcel_id: p.parcel_id, recipient_member_id: p.member_id };
  },
};

/** Dispute hold: a held photo is never removed by the 90-day retention job. */
export const photoHold: OpHandler<{ parcel_id: string; hold: boolean; reason: string }> = {
  scope: "branch",
  permission: ["exceptions.review"],
  run(ctx, tx, p, fx) {
    const parcel = tx.get("Parcels", p.parcel_id);
    if (!parcel) throw new AppError(404, "PARCEL_NOT_FOUND", "Parcel not found.", { retryable: false });
    if (str(parcel.photo_purged_at)) throw new AppError(409, "PHOTO_GONE", "This photo was already removed under the retention policy.", { retryable: false });
    tx.update("Parcels", p.parcel_id, { photo_hold: p.hold ? "true" : "", updated_at: ctx.nowIso });
    fx.audit(p.hold ? "parcel.photo.held" : "parcel.photo.released", "Parcel", p.parcel_id, { photo_hold: parcel.photo_hold }, { photo_hold: p.hold }, p.reason);
    return { parcel_id: p.parcel_id, hold: p.hold };
  },
};

/** Adds the photo to a parcel registered as "photo needed" (camera failed at the gate). */
export const photoAdd: OpHandler<{ parcel_id: string; photo_ref: string }> = {
  scope: "branch",
  permission: ["parcel.register", "parcel.batch.accept", "parcel.collect"],
  run(ctx, tx, p, fx) {
    const parcel = tx.get("Parcels", p.parcel_id);
    if (!parcel) throw new AppError(404, "PARCEL_NOT_FOUND", "Parcel not found.", { retryable: false });
    if (str(parcel.photo_ref)) throw new AppError(409, "PHOTO_EXISTS", "This parcel already has a photo.", { retryable: false });
    if (!/^(local|drive):[A-Za-z0-9_-]{10,200}$/.test(p.photo_ref)) throw new AppError(422, "PHOTO_REQUIRED", "The photo could not be attached. Take it again.", { retryable: false });
    tx.update("Parcels", p.parcel_id, { photo_ref: p.photo_ref, updated_at: ctx.nowIso });
    fx.resolveNotifications(`photo:${p.parcel_id}`);
    fx.audit("parcel.photo.added", "Parcel", p.parcel_id, { photo_ref: "" }, { photo_ref: "added" });
    return { parcel_id: p.parcel_id };
  },
};
