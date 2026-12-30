import "server-only";
import { parcelStage, type ParcelStage } from "@/lib/shared/parcel-status";
import { isWithinWindow, localDateKey } from "@/lib/shared/time";
import { normaliseMemberId, normaliseRoom } from "@/lib/shared/validation";
import { ROLE_LABEL, type Permission } from "@/lib/shared/permissions";
import { actorFromStaff, branchSettings, can, type Actor } from "./auth/actor";
import type { Rec, WorkbookStore } from "./db/store";
import type { Runtime } from "./runtime";
import { nextBatchNo, scheduleFor } from "./domain/parcels";
import { listOf } from "./domain/common";
import { num, str } from "./ops/types";
import { AppError } from "./errors";

/** All reads use the committed read model: unsynced local drafts never appear in reports. */

export function staffNames(runtime: Runtime): Map<string, string> {
  return new Map(runtime.central.all("Staff").map((s) => [str(s.staff_id), str(s.display_name)]));
}

function isToday(iso: unknown, tz: string, today: string): boolean {
  return !!iso && localDateKey(str(iso), tz) === today;
}

function parcelView(p: Rec, now: number, names: Map<string, string>) {
  const stage = parcelStage(p, now);
  return {
    parcel_id: str(p.parcel_id),
    recipient_member_id: str(p.recipient_member_id),
    gate_location: str(p.gate_location),
    received_at: str(p.received_at),
    received_by: names.get(str(p.received_by)) ?? str(p.received_by),
    received_by_id: str(p.received_by),
    status: str(p.status),
    stage,
    available_from: str(p.available_from),
    batch_id: str(p.batch_id),
    holder: names.get(str(p.holder_staff_id)) ?? "",
    holder_staff_id: str(p.holder_staff_id),
    handover_id: str(p.handover_id),
    collected_at: str(p.collected_at),
    has_photo: !!str(p.photo_ref),
    label_text: str(p.label_text),
    photo_hold: str(p.photo_hold) === "true",
    photo_purged_at: str(p.photo_purged_at),
    unidentified: !str(p.recipient_member_id),
    origin: str(p.origin),
    version: num(p.version),
  };
}

function laundryTotals(store: WorkbookStore, tz: string, today: string) {
  const openCycles = store.all("LaundryCycles").filter((c) => c.status === "open");
  const openIds = new Set(openCycles.map((c) => str(c.cycle_id)));
  const returnsByIntake = new Map(store.all("LaundryReturns").map((r) => [str(r.intake_id), r]));
  let intakeToday = 0;
  let outstandingQty = 0;
  let outstandingStudents = 0;
  for (const i of store.all("LaundryIntake")) {
    if (i.status !== "active") continue;
    if (isToday(i.recorded_at, tz, today)) intakeToday += num(i.count);
    if (openIds.has(str(i.cycle_id))) {
      const r = returnsByIntake.get(str(i.intake_id));
      // Once a return is saved the work is done; clothes saved as missing have their own list.
      if (!r) {
        outstandingQty += num(i.count);
        outstandingStudents += 1;
      }
    }
  }
  const returnToday = store.all("LaundryReturns").filter((r) => isToday(r.recorded_at, tz, today)).reduce((s, r) => s + num(r.returned_count), 0);
  return { intakeToday, returnToday, openCycles: openCycles.length, outstandingQty, outstandingStudents };
}

function parcelTotals(store: WorkbookStore, tz: string, today: string, now: number) {
  const counts: Record<ParcelStage, number> = { at_gate: 0, in_transit: 0, awaiting_window: 0, needs_release: 0, ready: 0, handover_pending: 0, with_staff: 0, collected: 0, unidentified: 0, photo_needed: 0 };
  let receivedToday = 0;
  let collectedToday = 0;
  let pendingPrevious = 0;
  for (const p of store.all("Parcels")) {
    const stage = parcelStage(p, now);
    counts[stage] += 1;
    if (isToday(p.received_at, tz, today)) receivedToday += 1;
    if (isToday(p.collected_at, tz, today)) collectedToday += 1;
    if (stage !== "collected" && localDateKey(str(p.received_at), tz) < today) pendingPrevious += 1;
  }
  return { receivedToday, collectedToday, pendingPrevious, ...counts };
}

export function notificationsFor(store: WorkbookStore, actor: Actor) {
  return store
    .all("Notifications")
    .filter((n) => n.status === "open")
    .filter((n) => {
      const a = str(n.audience);
      if (a.startsWith("staff:")) return a === `staff:${actor.staffId}`;
      return actor.permissions.has(a as Permission);
    })
    .slice(-50)
    .reverse()
    .map((n) => ({ id: str(n.notification_id), kind: str(n.kind), title: str(n.title), body: str(n.body), record_type: str(n.record_type), record_id: str(n.record_id), created_at: str(n.created_at) }));
}

export function pendingTasks(runtime: Runtime, store: WorkbookStore, actor: Actor) {
  const now = Date.now();
  const names = staffNames(runtime);
  const tasks: Array<{ kind: string; title: string; detail: string; href: string; at: string; tone: "warn" | "info" | "danger" }> = [];
  if (can(actor, "parcel.batch.accept")) {
    for (const b of store.all("ParcelBatches").filter((b) => b.status === "carried" || b.status === "discrepancy" || (b.status === "pending" && !str(b.carrier_staff)))) {
      tasks.push({ kind: "batch", title: b.status === "discrepancy" ? "Count did not match — count again" : "Parcels arriving from the gate", detail: `${b.outgoing_count} parcel(s) from ${names.get(str(b.created_by)) ?? "gate"}`, href: `/transfers?batch=${b.batch_id}`, at: str(b.created_at), tone: b.status === "discrepancy" ? "danger" : "info" });
    }
  }
  if (can(actor, "parcel.batch.carry")) {
    for (const b of store.all("ParcelBatches").filter((b) => b.status === "pending" && b.carrier_staff === actor.staffId)) {
      tasks.push({ kind: "carry", title: "Take parcels from the gate", detail: `${names.get(str(b.created_by)) ?? "The guard"} is waiting for you`, href: "/transfers", at: str(b.created_at), tone: "warn" });
    }
  }
  if (can(actor, "parcel.batch.create")) {
    const atGate = store.all("Parcels").filter((p) => p.status === "at_gate");
    if (atGate.length) tasks.push({ kind: "gate", title: "Parcels waiting at the gate", detail: `${atGate.length} to send to the parcel room`, href: "/transfers", at: str(atGate[0].received_at), tone: "warn" });
  }
  for (const h of store.all("StaffHandovers").filter((h) => h.status === "pending" && h.to_staff === actor.staffId)) {
    tasks.push({ kind: "handover", title: "Parcels handed to you", detail: `${listOf(h.parcel_ids).length} parcel(s) from ${names.get(str(h.from_staff)) ?? "parcel room"}`, href: "/transfers", at: str(h.created_at), tone: "info" });
  }
  if (can(actor, "exceptions.review")) {
    for (const e of store.all("Exceptions").filter((e) => e.status === "open")) tasks.push({ kind: "exception", title: "Please check", detail: str(e.summary), href: `/pending#exc-${e.exception_id}`, at: str(e.raised_at), tone: "danger" });
    const release = store.all("Parcels").filter((p) => parcelStage(p, now) === "needs_release");
    if (release.length) tasks.push({ kind: "release", title: "Parcels need to be released", detail: `${release.length} waiting — collection time is not set`, href: "/parcels?tab=room", at: "", tone: "warn" });
  }
  if (can(actor, "conflicts.resolve")) {
    for (const c of store.all("SyncConflicts").filter((c) => c.status === "open")) tasks.push({ kind: "conflict", title: "Entry to double-check", detail: `${c.op_type} by ${names.get(str(c.submitted_by)) ?? "staff"}`, href: `/pending#cfl-${c.conflict_id}`, at: str(c.detected_at), tone: "danger" });
  }
  if (can(actor, "laundry.cycle.manage")) {
    const today = localDateKey(now, branchTz(runtime, actor.branchId));
    for (const c of store.all("LaundryCycles").filter((c) => c.status === "open" && str(c.expected_return_date) && str(c.expected_return_date) < today)) {
      tasks.push({ kind: "cycle", title: "Laundry round is overdue", detail: `${c.label} — expected ${c.expected_return_date}`, href: `/laundry/cycles?cycle=${c.cycle_id}`, at: str(c.opened_at), tone: "warn" });
    }
  }
  // TODO(human): order `tasks` so the most urgent work appears first on the dashboard and the
  // Pending Tasks page (the dashboard shows only the first 12). Each task has `kind`, `tone`
  // ("danger" | "warn" | "info") and `at` (ISO time, may be ""). Sort in place, then return.
  return tasks;
}

function branchTz(runtime: Runtime, branchId: string): string {
  return str(runtime.central.get("Branches", branchId)?.timezone) || "Asia/Kolkata";
}

const ACTIVITY_PERMS: Array<[string, Permission[]]> = [
  ["laundry.", ["laundry.view", "laundry.intake", "laundry.return"]],
  ["parcel.", ["parcel.view"]],
  ["student.", ["students.view"]],
  ["staff.", ["staff.view"]],
  ["settings.", ["settings.view"]],
  ["floor.", ["settings.view"]],
];

export function activity(runtime: Runtime, store: WorkbookStore, actor: Actor, opts: { mine?: boolean; limit?: number; before?: string; q?: string } = {}) {
  const names = staffNames(runtime);
  const audit = can(actor, "audit.view");
  const out = [];
  const rows = store.all("AuditEvents");
  for (let i = rows.length - 1; i >= 0 && out.length < (opts.limit ?? 50); i -= 1) {
    const e = rows[i];
    if (opts.before && str(e.occurred_at) >= opts.before) continue;
    if (opts.mine && e.actor_id !== actor.staffId) continue;
    if (!audit && e.actor_id !== actor.staffId) {
      const rule = ACTIVITY_PERMS.find(([prefix]) => str(e.action).startsWith(prefix));
      if (!rule || !can(actor, ...rule[1])) continue;
    }
    if (opts.q) {
      const q = opts.q.toLowerCase();
      if (!`${e.action} ${e.record_id} ${e.after_json} ${e.detail}`.toLowerCase().includes(q)) continue;
    }
    out.push({ id: str(e.event_id), at: str(e.occurred_at), actor: names.get(str(e.actor_id)) ?? str(e.actor_id), actor_id: str(e.actor_id), action: str(e.action), record_type: str(e.record_type), record_id: str(e.record_id), detail: str(e.detail), origin: str(e.origin), ...(audit ? { before: str(e.before_json), after: str(e.after_json) } : {}) });
  }
  return out;
}

export function dashboard(runtime: Runtime, store: WorkbookStore, actor: Actor) {
  const now = Date.now();
  const tz = actor.timeZone;
  const today = localDateKey(now, tz);
  const settings = branchSettings(runtime, actor.branchId);
  const schedule = scheduleFor({ settings, timeZone: tz });
  return {
    today,
    laundry: can(actor, "laundry.view", "laundry.intake", "laundry.return") ? laundryTotals(store, tz, today) : null,
    parcels: can(actor, "parcel.view", "parcel.register") ? parcelTotals(store, tz, today, now) : null,
    collectionWindow: { start: settings.parcel_collection_start, end: settings.parcel_collection_end, open: isWithinWindow(now, schedule) },
    tasks: pendingTasks(runtime, store, actor).slice(0, 12),
    notifications: notificationsFor(store, actor).slice(0, 8),
    recent: activity(runtime, store, actor, { limit: 8 }),
    mine: myWorkToday(store, actor, tz, today),
    missing: can(actor, "laundry.view", "laundry.return") ? missingClothes(store) : null,
    waiting: can(actor, "parcel.view", "parcel.collect") ? parcelNotice(store, now).rows.filter((r) => r.ready).slice(0, 8) : null,
    checks: can(actor, "reports.view") ? recordChecks(store).filter((c) => can(actor, c.area === "laundry" ? "laundry.view" : "parcel.view")) : null,
  };
}

/** Whose clothes are missing right now, newest first. Extra clothes are left out: nobody is short. */
function missingClothes(store: WorkbookStore) {
  const open = store.all("LostClothesReports").filter((r) => r.status === "open" && r.kind === "missing");
  return {
    students: new Set(open.map((r) => str(r.member_id))).size,
    clothes: open.reduce((n, r) => n - num(r.difference), 0),
    rows: open.slice(-6).reverse().map((r) => ({ id: str(r.report_id), member_id: str(r.member_id), room: str(r.room), count: -num(r.difference) })),
  };
}

/** Parcels in the room with a known owner: what the printed notice shows, sorted so a student finds their own line fast. */
export function parcelNotice(store: WorkbookStore, now = Date.now()) {
  const students = new Map(store.all("Students").map((s) => [str(s.member_id), s]));
  const rows = store
    .all("Parcels")
    .map((p) => ({ p, stage: parcelStage(p, now) }))
    .filter(({ stage }) => stage === "ready" || stage === "awaiting_window")
    .map(({ p, stage }) => {
      const s = students.get(str(p.recipient_member_id));
      return { parcel_id: str(p.parcel_id), member_id: str(p.recipient_member_id), name: str(s?.display_name), room: str(s?.room), ready: stage === "ready", available_from: str(p.available_from) };
    })
    .sort((a, b) => a.member_id.localeCompare(b.member_id, undefined, { numeric: true }) || a.parcel_id.localeCompare(b.parcel_id));
  return { rows, generatedAt: new Date(now).toISOString() };
}

/**
 * Do the saved records agree with each other? Every total on screen is added up from these rows,
 * so a zero here means the totals can be trusted. It only reads; a person decides what to fix.
 */
export function recordChecks(store: WorkbookStore) {
  const intakes = store.all("LaundryIntake").filter((i) => i.status === "active");
  const intakeById = new Map(intakes.map((i) => [str(i.intake_id), i]));
  const reported = new Set(store.all("LostClothesReports").map((r) => str(r.intake_id)));
  const known = new Set(store.all("Students").map((s) => str(s.member_id)));
  const parcels = store.all("Parcels");
  const moved = new Set(store.all("ParcelCustodyEvents").map((e) => str(e.parcel_id)));
  const collected = new Set(store.all("ParcelCollections").flatMap((c) => listOf(c.parcel_ids)));
  const seen = new Set<string>();
  const twice = intakes.filter((i) => {
    const key = `${i.cycle_id}|${i.member_id}`;
    if (seen.has(key)) return true;
    seen.add(key);
    return false;
  });
  const returns = store.all("LaundryReturns");
  const check = (area: "laundry" | "parcels", key: string, bad: string[]) => ({ area, key, count: bad.length, examples: [...new Set(bad)].slice(0, 5) });
  return [
    check("laundry", "count", returns.filter((r) => { const i = intakeById.get(str(r.intake_id)); return i && num(i.count) !== num(r.returned_count) && !reported.has(str(r.intake_id)); }).map((r) => str(r.member_id))),
    check("laundry", "noIntake", returns.filter((r) => !intakeById.has(str(r.intake_id))).map((r) => str(r.member_id))),
    check("laundry", "twice", twice.map((i) => str(i.member_id))),
    check("laundry", "student", intakes.filter((i) => !known.has(str(i.member_id))).map((i) => str(i.member_id))),
    check("parcels", "handover", parcels.filter((p) => (p.status === "collected") !== collected.has(str(p.parcel_id))).map((p) => str(p.parcel_id))),
    check("parcels", "history", parcels.filter((p) => !moved.has(str(p.parcel_id))).map((p) => str(p.parcel_id))),
    check("parcels", "student", parcels.filter((p) => str(p.recipient_member_id) && !known.has(str(p.recipient_member_id))).map((p) => str(p.parcel_id))),
  ];
}

function myWorkToday(store: WorkbookStore, actor: Actor, tz: string, today: string) {
  const sessions = store.all("LaundryRoomSessions").filter((s) => s.staff_id === actor.staffId && isToday(s.submitted_at, tz, today));
  return {
    roomsIntake: sessions.filter((s) => s.mode === "intake").length,
    roomsReturn: sessions.filter((s) => s.mode === "return").length,
    clothesIntake: sessions.filter((s) => s.mode === "intake").reduce((a, s) => a + num(s.total_count), 0),
    clothesReturn: sessions.filter((s) => s.mode === "return").reduce((a, s) => a + num(s.total_count), 0),
    parcelsRegistered: store.all("Parcels").filter((p) => p.received_by === actor.staffId && isToday(p.received_at, tz, today)).length,
    parcelsHandedOver: store.all("Parcels").filter((p) => p.collected_by === actor.staffId && isToday(p.collected_at, tz, today)).length,
  };
}

export function laundryContext(store: WorkbookStore) {
  const floors = store.all("Floors").filter((f) => f.status === "active").sort((a, b) => num(a.sort_order) - num(b.sort_order)).map((f) => ({ floor_id: str(f.floor_id), label: str(f.label) }));
  const cycles = store.all("LaundryCycles").filter((c) => c.status === "open").map((c) => ({ cycle_id: str(c.cycle_id), label: str(c.label), collection_date: str(c.collection_date), expected_return_date: str(c.expected_return_date) }));
  return { floors, cycles };
}

/** Room-wise progress of one cycle, computed only from server-confirmed records. */
export function cycleProgress(store: WorkbookStore, cycleId: string) {
  const cycle = store.get("LaundryCycles", cycleId);
  if (!cycle) throw new AppError(404, "CYCLE_NOT_FOUND", "Cycle not found.", { retryable: false });
  const floors = new Map(store.all("Floors").map((f) => [str(f.floor_id), str(f.label)]));
  const returns = new Map(store.all("LaundryReturns").filter((r) => r.cycle_id === cycleId).map((r) => [str(r.intake_id), r]));
  const reported = new Set(store.all("LostClothesReports").filter((r) => r.cycle_id === cycleId).map((r) => str(r.intake_id)));
  const rooms = new Map<string, { floor_id: string; floor: string; room: string; students: number; intake: number; returned: number; outstandingStudents: number; outstandingQty: number }>();
  const outstanding: Array<{ member_id: string; room: string; floor: string; intake: number; returned: number | null }> = [];
  for (const i of store.all("LaundryIntake").filter((x) => x.cycle_id === cycleId && x.status === "active")) {
    const key = `${i.floor_id}|${i.room}`;
    const room = rooms.get(key) ?? { floor_id: str(i.floor_id), floor: floors.get(str(i.floor_id)) ?? "", room: str(i.room), students: 0, intake: 0, returned: 0, outstandingStudents: 0, outstandingQty: 0 };
    const r = returns.get(str(i.intake_id));
    room.students += 1;
    room.intake += num(i.count);
    if (r) room.returned += num(r.returned_count);
    if (!r || (num(r.returned_count) !== num(i.count) && !reported.has(str(i.intake_id)))) {
      room.outstandingStudents += 1;
      room.outstandingQty += num(i.count) - (r ? num(r.returned_count) : 0);
      outstanding.push({ member_id: str(i.member_id), room: str(i.room), floor: room.floor, intake: num(i.count), returned: r ? num(r.returned_count) : null });
    }
    rooms.set(key, room);
  }
  const list = [...rooms.values()].sort((a, b) => a.floor.localeCompare(b.floor) || a.room.localeCompare(b.room, undefined, { numeric: true }));
  return {
    cycle: { cycle_id: cycleId, label: str(cycle.label), status: str(cycle.status), collection_date: str(cycle.collection_date), expected_return_date: str(cycle.expected_return_date), opened_at: str(cycle.opened_at), closed_at: str(cycle.closed_at) },
    rooms: list,
    totals: { students: list.reduce((a, r) => a + r.students, 0), intake: list.reduce((a, r) => a + r.intake, 0), returned: list.reduce((a, r) => a + r.returned, 0), outstandingStudents: outstanding.length },
    outstanding,
    canClose: outstanding.length === 0 && list.length > 0,
    openConflicts: store.all("SyncConflicts").filter((c) => c.status === "open" && c.record_id === cycleId).length,
  };
}

/** Existing intake entries for one room in a cycle (used to show progress and corrections). */
export function roomEntries(runtime: Runtime, store: WorkbookStore, actor: Actor, cycleId: string, roomRaw: string) {
  const room = normaliseRoom(roomRaw);
  if (!room) return [];
  const returns = new Map(store.all("LaundryReturns").filter((r) => r.cycle_id === cycleId).map((r) => [str(r.intake_id), r]));
  const windowMs = (num(branchSettings(runtime, actor.branchId).correction_window_minutes) || 15) * 60000;
  const names = staffNames(runtime);
  return store
    .all("LaundryIntake")
    .filter((i) => i.cycle_id === cycleId && i.room === room && i.status === "active")
    .map((i) => {
      const r = returns.get(str(i.intake_id));
      const age = Date.now() - Date.parse(str(i.recorded_at));
      const student = store.all("Students").find((s) => s.member_id === i.member_id);
      return {
        intake_id: str(i.intake_id),
        member_id: str(i.member_id),
        display_name: str(student?.display_name),
        count: num(i.count),
        returned: r ? num(r.returned_count) : null,
        recorded_at: str(i.recorded_at),
        recorded_by: names.get(str(i.recorded_by)) ?? "",
        correctable: !r && (actor.permissions.has("corrections.override") || (i.recorded_by === actor.staffId && age <= windowMs)),
        correctable_until: new Date(Date.parse(str(i.recorded_at)) + windowMs).toISOString(),
      };
    });
}

export function studentLookup(store: WorkbookStore, memberRaw: string) {
  const memberId = normaliseMemberId(memberRaw);
  if (!memberId) return null;
  const s = store.all("Students").find((x) => x.member_id === memberId);
  if (!s) return null;
  const floor = store.get("Floors", str(s.floor_id));
  return { student_id: str(s.student_id), member_id: memberId, display_name: str(s.display_name), room: str(s.room), floor: str(floor?.label), status: str(s.status) };
}

/** For Return mode: does this student have an intake in the cycle? The count stays hidden (blind recount). */
export function intakeStatus(store: WorkbookStore, cycleId: string, memberRaw: string) {
  const memberId = normaliseMemberId(memberRaw);
  if (!memberId) return null;
  const intake = store.all("LaundryIntake").find((i) => i.cycle_id === cycleId && i.member_id === memberId && i.status === "active");
  if (!intake) return { member_id: memberId, has_intake: false as const };
  const ret = store.all("LaundryReturns").find((r) => r.intake_id === intake.intake_id);
  return { member_id: memberId, has_intake: true as const, intake_id: str(intake.intake_id), room: str(intake.room), returned: !!ret };
}

export function parcelQueues(runtime: Runtime, store: WorkbookStore) {
  const now = Date.now();
  const names = staffNames(runtime);
  const all = store.all("Parcels").map((p) => parcelView(p, now, names));
  const by = (stage: ParcelStage) => all.filter((p) => p.stage === stage);
  return {
    at_gate: by("at_gate"),
    in_transit: by("in_transit"),
    awaiting_window: by("awaiting_window"),
    needs_release: by("needs_release"),
    unidentified: all.filter((p) => p.unidentified && p.stage !== "collected"),
    photo_needed: all.filter((p) => !p.has_photo && !p.photo_purged_at && p.stage !== "collected"),
    ready: by("ready"),
    handover_pending: by("handover_pending"),
    with_staff: by("with_staff"),
    collected_recent: by("collected").slice(-30).reverse(),
  };
}

export function parcelsForMember(runtime: Runtime, store: WorkbookStore, memberRaw: string) {
  const memberId = normaliseMemberId(memberRaw);
  if (!memberId) return { member_id: null, student: null, parcels: [] };
  const now = Date.now();
  const names = staffNames(runtime);
  return {
    member_id: memberId,
    student: studentLookup(store, memberId),
    parcels: store
      .all("Parcels")
      .filter((p) => p.recipient_member_id === memberId && p.status !== "collected")
      .map((p) => parcelView(p, now, names)),
  };
}

export function parcelDetail(runtime: Runtime, store: WorkbookStore, parcelId: string) {
  const p = store.get("Parcels", parcelId);
  if (!p) throw new AppError(404, "PARCEL_NOT_FOUND", "Parcel not found in your branch.", { retryable: false });
  const names = staffNames(runtime);
  const events = store
    .all("ParcelCustodyEvents")
    .filter((e) => e.parcel_id === parcelId)
    .map((e) => ({ id: str(e.event_id), type: str(e.event_type), from: str(e.from_location), to: str(e.to_location), from_staff: names.get(str(e.from_staff)) ?? "", to_staff: names.get(str(e.to_staff)) ?? "", at: str(e.occurred_at), by: names.get(str(e.recorded_by)) ?? "", reference: str(e.reference_id), note: str(e.note) }));
  const corrections = store.all("Corrections").filter((c) => c.record_id === parcelId).map((c) => ({ field: str(c.field), from: str(c.original_value), to: str(c.corrected_value), reason: str(c.reason), at: str(c.occurred_at), by: names.get(str(c.actor_id)) ?? "" }));
  return { parcel: parcelView(p, Date.now(), names), student: studentLookup(store, str(p.recipient_member_id)), events, corrections };
}

export function transfers(runtime: Runtime, store: WorkbookStore, actor: Actor) {
  const names = staffNames(runtime);
  const now = Date.now();
  const batches = store
    .all("ParcelBatches")
    .filter((b) => b.status === "pending" || b.status === "carried" || b.status === "discrepancy")
    .map((b) => ({ batch_id: str(b.batch_id), batch_no: num(b.batch_no), carrier: names.get(str(b.carrier_staff)) ?? "", carrier_mine: b.carrier_staff === actor.staffId, not_taken: b.status === "pending" && !!str(b.carrier_staff), parcel_ids: listOf(b.parcel_ids), outgoing_count: num(b.outgoing_count), created_at: str(b.created_at), created_by: names.get(str(b.created_by)) ?? "", created_by_id: str(b.created_by), status: str(b.status), attempts: num(b.attempts), receiving_count: str(b.receiving_count), note: str(b.note) }));
  const recentBatches = store.all("ParcelBatches").filter((b) => b.status === "accepted" || b.status === "cancelled").slice(-15).reverse().map((b) => ({ batch_id: str(b.batch_id), batch_no: num(b.batch_no), count: num(b.outgoing_count), status: str(b.status), created_at: str(b.created_at), received_at: str(b.received_at), received_by: names.get(str(b.received_by)) ?? "" }));
  const handovers = store
    .all("StaffHandovers")
    .filter((h) => h.status === "pending" || (h.status === "accepted" && store.all("Parcels").some((p) => p.handover_id === h.handover_id && p.status === "with_staff")))
    .map((h) => ({ handover_id: str(h.handover_id), parcel_ids: listOf(h.parcel_ids), from: names.get(str(h.from_staff)) ?? "", to: names.get(str(h.to_staff)) ?? "", to_staff_id: str(h.to_staff), status: str(h.status), created_at: str(h.created_at), note: str(h.note), mine: h.to_staff === actor.staffId }));
  const colleagues = (p: Permission) => runtime.central
    .all("Staff")
    .map((s) => ({ s, a: actorFromStaff(runtime, s) }))
    .filter(({ a }) => a && a.branchId === actor.branchId && a.permissions.has(p) && a.staffId !== actor.staffId)
    .map(({ s, a }) => ({ staff_id: str(s.staff_id), name: str(s.display_name), role: ROLE_LABEL[a!.role] }));
  const receivers = colleagues("parcel.handover.receive");
  const carriers = colleagues("parcel.batch.carry");
  const atGate = store.all("Parcels").filter((p) => p.status === "at_gate").map((p) => parcelView(p, now, names));
  const inRoom = store.all("Parcels").filter((p) => p.status === "in_room").map((p) => parcelView(p, now, names));
  const withStaff = store.all("Parcels").filter((p) => p.status === "with_staff").map((p) => parcelView(p, now, names));
  return { nextBatch: nextBatchNo(store.all("ParcelBatches"), now, actor.timeZone), batches, recentBatches, handovers, receivers, carriers, atGate, inRoom, withStaff };
}

export function search(runtime: Runtime, store: WorkbookStore, actor: Actor, qRaw: string) {
  const q = qRaw.trim();
  if (q.length < 2) return [];
  const upper = q.toUpperCase();
  const lower = q.toLowerCase();
  const results: Array<{ type: string; id: string; title: string; subtitle: string; href: string }> = [];
  if (can(actor, "parcel.view")) {
    for (const p of store.all("Parcels")) {
      if (str(p.parcel_id).includes(upper) || str(p.recipient_member_id) === upper) {
        results.push({ type: "parcel", id: str(p.parcel_id), title: str(p.parcel_id), subtitle: `${p.recipient_member_id} · ${parcelStage(p, Date.now()).replace(/_/g, " ")}`, href: `/parcels/${encodeURIComponent(str(p.parcel_id))}` });
      }
    }
  }
  if (can(actor, "students.view")) {
    for (const s of store.all("Students")) {
      if (str(s.member_id).includes(upper) || str(s.display_name).toLowerCase().includes(lower) || str(s.room) === upper) {
        results.push({ type: "student", id: str(s.member_id), title: `${s.display_name}`, subtitle: `Member ${s.member_id}${s.room ? ` · Room ${s.room}` : ""}${s.status !== "active" ? " · inactive" : ""}`, href: `/search/member/${encodeURIComponent(str(s.member_id))}` });
      }
    }
  }
  if (can(actor, "laundry.view", "laundry.intake", "laundry.return")) {
    const room = normaliseRoom(q);
    if (room) {
      const cycles = store.all("LaundryCycles").filter((c) => c.status === "open");
      for (const c of cycles) {
        const n = store.all("LaundryIntake").filter((i) => i.cycle_id === c.cycle_id && i.room === room && i.status === "active").length;
        if (n) results.push({ type: "room", id: `${c.cycle_id}:${room}`, title: `Room ${room}`, subtitle: `${n} student(s) in ${c.label}`, href: `/laundry/cycles?cycle=${c.cycle_id}&room=${room}` });
      }
    }
  }
  if (can(actor, "staff.view")) {
    for (const s of runtime.central.all("Staff")) {
      if (s.branch_id !== actor.branchId && !actor.allBranches) continue;
      if (str(s.display_name).toLowerCase().includes(lower) || str(s.login_id).includes(lower)) results.push({ type: "staff", id: str(s.staff_id), title: str(s.display_name), subtitle: `${s.login_id}`, href: `/admin/staff?staff=${s.staff_id}` });
    }
  }
  return results.slice(0, 40);
}

/** Full history of one Member ID: laundry and parcels (staff permissions permitting). */
export function memberHistory(runtime: Runtime, store: WorkbookStore, actor: Actor, memberRaw: string) {
  const memberId = normaliseMemberId(memberRaw);
  if (!memberId) throw new AppError(422, "INVALID_MEMBER_ID", "Member ID is not valid.", { retryable: false });
  const names = staffNames(runtime);
  const student = studentLookup(store, memberId);
  const cycles = new Map(store.all("LaundryCycles").map((c) => [str(c.cycle_id), c]));
  const laundry = can(actor, "laundry.view", "laundry.intake", "laundry.return")
    ? store
        .all("LaundryIntake")
        .filter((i) => i.member_id === memberId)
        .map((i) => {
          const r = store.all("LaundryReturns").find((x) => x.intake_id === i.intake_id);
          return { intake_id: str(i.intake_id), cycle: str(cycles.get(str(i.cycle_id))?.label), cycle_status: str(cycles.get(str(i.cycle_id))?.status), room: str(i.room), count: num(i.count), returned: r ? num(r.returned_count) : null, recorded_at: str(i.recorded_at), recorded_by: names.get(str(i.recorded_by)) ?? "", corrections: store.all("Corrections").filter((c) => c.record_id === i.intake_id).map((c) => ({ field: str(c.field), from: str(c.original_value), to: str(c.corrected_value), at: str(c.occurred_at), reason: str(c.reason) })) };
        })
        .reverse()
    : [];
  const parcels = can(actor, "parcel.view") ? store.all("Parcels").filter((p) => p.recipient_member_id === memberId).map((p) => parcelView(p, Date.now(), names)).reverse() : [];
  const lost = can(actor, "laundry.view", "laundry.return") ? lostClothes(runtime, store, "").filter((r) => r.member_id === memberId) : [];
  return { member_id: memberId, student, laundry, parcels, lost };
}

export function reports(runtime: Runtime, store: WorkbookStore, actor: Actor, from: string, to: string) {
  const tz = actor.timeZone;
  const inRange = (iso: unknown) => {
    if (!iso) return false;
    const d = localDateKey(str(iso), tz);
    return d >= from && d <= to;
  };
  const names = staffNames(runtime);
  const days = new Map<string, { date: string; intake: number; returned: number; parcelsReceived: number; parcelsCollected: number }>();
  const day = (iso: unknown) => {
    const d = localDateKey(str(iso), tz);
    let row = days.get(d);
    if (!row) days.set(d, (row = { date: d, intake: 0, returned: 0, parcelsReceived: 0, parcelsCollected: 0 }));
    return row;
  };
  for (const i of store.all("LaundryIntake")) if (i.status === "active" && inRange(i.recorded_at)) day(i.recorded_at).intake += num(i.count);
  for (const r of store.all("LaundryReturns")) if (inRange(r.recorded_at)) day(r.recorded_at).returned += num(r.returned_count);
  for (const p of store.all("Parcels")) {
    if (inRange(p.received_at)) day(p.received_at).parcelsReceived += 1;
    if (inRange(p.collected_at)) day(p.collected_at).parcelsCollected += 1;
  }
  const staffActivity = new Map<string, { name: string; actions: number }>();
  for (const e of store.all("AuditEvents")) {
    if (!inRange(e.occurred_at)) continue;
    const s = staffActivity.get(str(e.actor_id)) ?? { name: names.get(str(e.actor_id)) ?? str(e.actor_id), actions: 0 };
    s.actions += 1;
    staffActivity.set(str(e.actor_id), s);
  }
  const custody = new Map<string, number>();
  for (const e of store.all("ParcelCustodyEvents")) if (inRange(e.occurred_at)) custody.set(str(e.event_type), (custody.get(str(e.event_type)) ?? 0) + 1);
  const cycles = store.all("LaundryCycles").filter((c) => c.status === "open").map((c) => {
    const p = cycleProgress(store, str(c.cycle_id));
    return { cycle_id: str(c.cycle_id), label: str(c.label), ...p.totals, expected_return_date: str(c.expected_return_date) };
  });
  const now = Date.now();
  const pending = store.all("Parcels").filter((p) => p.status !== "collected").map((p) => parcelView(p, now, names)).filter((p) => localDateKey(p.received_at, tz) < localDateKey(now, tz));
  const exceptions = store.all("Exceptions").filter((e) => inRange(e.raised_at) || e.status === "open").map((e) => ({ id: str(e.exception_id), kind: str(e.kind), summary: str(e.summary), status: str(e.status), raised_at: str(e.raised_at), note: str(e.note) }));
  return {
    from,
    to,
    daily: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)),
    outstandingCycles: cycles,
    pendingParcels: pending,
    custody: Object.fromEntries(custody),
    staffActivity: [...staffActivity.values()].sort((a, b) => b.actions - a.actions),
    exceptions,
    conflicts: store.all("SyncConflicts").filter((c) => c.status === "open").length,
    generatedAt: new Date().toISOString(),
    source: "Server-confirmed records only (Google Sheets). Unsynced device drafts are excluded.",
  };
}

/**
 * Per-staff work summary (monitoring requirement). Operational counts per person for a period —
 * for planning and verification, not a performance ranking. Server-confirmed records only.
 */
export function staffWork(runtime: Runtime, store: WorkbookStore, actor: Actor, from: string, to: string) {
  const tz = actor.timeZone;
  const inRange = (iso: unknown) => {
    if (!iso) return false;
    const d = localDateKey(str(iso), tz);
    return d >= from && d <= to;
  };
  type Row = { staff_id: string; name: string; role: string; intakeRooms: number; intakeClothes: number; returnRooms: number; returnClothes: number; lostReports: number; parcelsRegistered: number; batchesSent: number; batchesAccepted: number; parcelsHandedOver: number; corrections: number; signIns: number; lastActive: string };
  const rows = new Map<string, Row>();
  const row = (id: string): Row => {
    let r = rows.get(id);
    if (!r) {
      const s = runtime.central.get("Staff", id);
      r = { staff_id: id, name: str(s?.display_name) || id, role: str(s?.role), intakeRooms: 0, intakeClothes: 0, returnRooms: 0, returnClothes: 0, lostReports: 0, parcelsRegistered: 0, batchesSent: 0, batchesAccepted: 0, parcelsHandedOver: 0, corrections: 0, signIns: 0, lastActive: "" };
      rows.set(id, r);
    }
    return r;
  };
  const touch = (r: Row, iso: unknown) => {
    if (str(iso) > r.lastActive) r.lastActive = str(iso);
  };
  for (const s of store.all("LaundryRoomSessions")) {
    if (!inRange(s.submitted_at)) continue;
    const r = row(str(s.staff_id));
    if (s.mode === "intake") { r.intakeRooms += 1; r.intakeClothes += num(s.total_count); } else { r.returnRooms += 1; r.returnClothes += num(s.total_count); }
    touch(r, s.submitted_at);
  }
  for (const l of store.all("LostClothesReports")) if (inRange(l.reported_at)) { const r = row(str(l.reported_by)); r.lostReports += 1; touch(r, l.reported_at); }
  for (const p of store.all("Parcels")) {
    if (inRange(p.received_at)) { const r = row(str(p.received_by)); r.parcelsRegistered += 1; touch(r, p.received_at); }
    if (inRange(p.collected_at)) { const r = row(str(p.collected_by)); r.parcelsHandedOver += 1; touch(r, p.collected_at); }
  }
  for (const b of store.all("ParcelBatches")) {
    if (inRange(b.created_at)) { const r = row(str(b.created_by)); r.batchesSent += 1; touch(r, b.created_at); }
    if (b.status === "accepted" && inRange(b.received_at)) { const r = row(str(b.received_by)); r.batchesAccepted += 1; touch(r, b.received_at); }
  }
  for (const c of store.all("Corrections")) if (inRange(c.occurred_at)) { const r = row(str(c.actor_id)); r.corrections += 1; touch(r, c.occurred_at); }
  for (const e of runtime.central.all("CentralAudit")) {
    if (e.action !== "auth.signed_in" || e.branch_id !== store.all("SystemMeta").find((m) => m.meta_key === "branch_id")?.meta_value || !inRange(e.occurred_at)) continue;
    const r = row(str(e.actor_id));
    r.signIns += 1;
    touch(r, e.occurred_at);
  }
  return { from, to, rows: [...rows.values()].filter((r) => r.staff_id !== "system" && r.staff_id !== "seed").sort((a, b) => a.name.localeCompare(b.name)) };
}

/** Lost-clothes reports (open by default) for the supervisor list and the lost-and-found desk. */
export function lostClothes(runtime: Runtime, store: WorkbookStore, status: string) {
  const names = staffNames(runtime);
  return store
    .all("LostClothesReports")
    .filter((r) => !status || r.status === status)
    .slice()
    .reverse()
    .map((r) => ({ report_id: str(r.report_id), member_id: str(r.member_id), room: str(r.room), intake_count: num(r.intake_count), returned_count: num(r.returned_count), difference: num(r.difference), kind: str(r.kind), status: str(r.status), reported_at: str(r.reported_at), reported_by: names.get(str(r.reported_by)) ?? "", resolved_at: str(r.resolved_at), resolved_by: names.get(str(r.resolved_by)) ?? "", resolution_note: str(r.resolution_note), expires_at: str(r.expires_at), cycle: str(store.get("LaundryCycles", str(r.cycle_id))?.label) }));
}
