import { LOOK_NAMES, MODES, MOTIONS, PICTURES, TITLES } from "./look";
import { z } from "zod";
import { ROLES } from "./permissions";

/**
 * Member ID: the institution's student identifier. The exact production format has not been
 * confirmed (decision register item 12), so validation is deliberately permissive: 1–24
 * characters of letters, digits and single hyphens. Stored upper-case and trimmed.
 */
export function normaliseMemberId(input: unknown): string | null {
  const id = String(input ?? "").trim().toUpperCase().replace(/\s+/g, "");
  if (!/^[A-Z0-9](?:[A-Z0-9]|-(?=[A-Z0-9])){0,23}$/.test(id)) return null;
  return id;
}

/** Room numbers are typed by the worker; 1–12 letters, digits, hyphens or slashes. */
export function normaliseRoom(input: unknown): string | null {
  const room = String(input ?? "").trim().toUpperCase().replace(/\s+/g, "");
  if (!/^[A-Z0-9][A-Z0-9/-]{0,11}$/.test(room)) return null;
  return room;
}

export const MAX_CLOTHES_PER_STUDENT = 200;

const memberIdSchema = z.string().transform((v, ctx) => {
  const id = normaliseMemberId(v);
  if (!id) {
    ctx.addIssue({ code: "custom", message: "Member ID must be 1–24 letters or digits." });
    return z.NEVER;
  }
  return id;
});

const roomSchema = z.string().transform((v, ctx) => {
  const room = normaliseRoom(v);
  if (!room) {
    ctx.addIssue({ code: "custom", message: "Room number must be 1–12 letters or digits." });
    return z.NEVER;
  }
  return room;
});

const idString = z.string().min(3).max(80).regex(/^[A-Za-z0-9_:-]+$/);
const countSchema = z.number().int().min(0).max(MAX_CLOTHES_PER_STUDENT);
const clock = z.string().regex(/^([01]?\d|2[0-3]):([0-5]\d)$|^$/);

export const OPERATION_SCHEMAS = {
  // Laundry
  "laundry.cycle.open": z.object({ label: z.string().trim().min(1).max(60), collection_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), expected_return_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")), notes: z.string().max(300).optional() }),
  "laundry.cycle.close": z.object({ cycle_id: idString }),
  "laundry.intake.submitRoom": z.object({
    cycle_id: idString,
    floor_id: idString,
    room: roomSchema,
    entries: z.array(z.object({ entry_id: z.string().min(1).max(64), member_id: z.string().max(40), count: z.number() })).min(1).max(60),
  }),
  "laundry.return.submitRoom": z.object({
    cycle_id: idString,
    floor_id: idString,
    room: roomSchema,
    entries: z.array(z.object({ entry_id: z.string().min(1).max(64), member_id: z.string().max(40), count: z.number() })).min(1).max(60),
  }),
  "laundry.intake.correct": z.object({
    intake_id: idString,
    count: countSchema.min(1).optional(),
    member_id: memberIdSchema.optional(),
    reason: z.string().trim().min(3).max(300),
  }),
  // Confirmed: after a recount still differs, the worker informs; a lost-clothes report is kept 30 days.
  "laundry.lost.report": z.object({ cycle_id: idString, floor_id: idString, room: roomSchema, member_id: memberIdSchema, returned_count: countSchema, note: z.string().max(300).optional() }),
  "laundry.lost.resolve": z.object({ report_id: idString, note: z.string().trim().min(2).max(300) }),

  // Parcels
  "parcel.register": z
    .object({
      member_id: memberIdSchema.optional(),
      unidentified: z.boolean().optional(),
      label_text: z.string().trim().max(120).optional(),
      photo_ref: z.string().min(8).max(200).optional(),
      photo_missing: z.boolean().optional(),
      gate_location: z.string().trim().min(1).max(60),
      client_received_at: z.string().max(40).optional(),
    })
    .refine((v) => (v.unidentified ? (v.label_text ?? "").length >= 2 : !!v.member_id), { message: "Enter the Member ID, or mark the parcel unidentified and type the name on the label." })
    .refine((v) => !!v.photo_ref || v.photo_missing === true, { message: "Take a photo of the package, or mark that the camera is not working." }),
  "parcel.photo.add": z.object({ parcel_id: idString, photo_ref: z.string().min(8).max(200) }),
  "parcel.assign": z.object({ parcel_id: idString, member_id: memberIdSchema, note: z.string().trim().min(3).max(300) }),
  "parcel.photo.hold": z.object({ parcel_id: idString, hold: z.boolean(), reason: z.string().trim().min(3).max(300) }),
  "parcel.correct": z.object({ parcel_id: idString, member_id: memberIdSchema, reason: z.string().trim().min(3).max(300) }),
  "parcel.batch.create": z.object({ parcel_ids: z.array(idString).min(1).max(200), outgoing_count: z.number().int().min(1).max(200), carrier_staff_id: idString, note: z.string().max(300).optional() }),
  "parcel.batch.cancel": z.object({ batch_id: idString, reason: z.string().trim().min(3).max(300) }),
  "parcel.batch.carry": z.object({ batch_id: idString, count: z.number().int().min(0).max(200) }),
  "parcel.batch.accept": z.object({ batch_id: idString, receiving_count: z.number().int().min(0).max(200) }),
  "parcel.release": z.object({ parcel_ids: z.array(idString).min(1).max(200), reason: z.string().trim().min(3).max(300) }),
  "parcel.collect": z.object({ member_id: memberIdSchema, parcel_ids: z.array(idString).min(1).max(50) }),
  "parcel.handover.create": z.object({ parcel_ids: z.array(idString).min(1).max(100), to_staff_id: idString, note: z.string().max(300).optional() }),
  "parcel.handover.accept": z.object({ handover_id: idString }),
  "parcel.handover.decline": z.object({ handover_id: idString, reason: z.string().trim().min(3).max(300) }),
  "parcel.handover.return": z.object({ parcel_ids: z.array(idString).min(1).max(100), note: z.string().max(300).optional() }),

  // Supervisor
  "exception.note": z.object({ exception_id: idString, note: z.string().trim().min(3).max(500), acknowledge: z.boolean().optional() }),
  "conflict.resolve": z.object({ conflict_id: idString, resolution: z.enum(["keep_server", "apply_client"]), verification_note: z.string().trim().min(5).max(500) }),
  "notification.resolve": z.object({ notification_id: idString }),

  // Students
  "student.upsert": z.object({
    student_id: idString.optional(),
    member_id: memberIdSchema,
    display_name: z.string().trim().min(1).max(120),
    room: z.string().max(12).optional().or(z.literal("")),
    floor_id: z.string().max(80).optional().or(z.literal("")),
    status: z.enum(["active", "inactive"]).default("active"),
    expected_version: z.number().int().optional(),
  }),
  "student.import.commit": z.object({
    file_name: z.string().max(200),
    preview_hash: z.string().length(64),
    rows: z.array(z.object({ member_id: z.string().max(40), display_name: z.string().max(120), room: z.string().max(20).optional(), floor: z.string().max(60).optional(), status: z.string().max(20).optional() })).min(1).max(5000),
  }),

  // Branch configuration
  "settings.update": z.object({ values: z.record(z.string().max(60), z.string().max(500)) }),
  "floor.upsert": z.object({ floor_id: idString.optional(), label: z.string().trim().min(1).max(40), sort_order: z.number().int().min(0).max(999), status: z.enum(["active", "inactive"]).default("active") }),

  // Central
  "staff.upsert": z.object({
    staff_id: idString.optional(),
    login_id: z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,40}$/),
    display_name: z.string().trim().min(1).max(120),
    email: z.string().trim().max(160).optional().or(z.literal("")),
    branch_id: idString,
    role: z.enum(ROLES),
    status: z.enum(["active", "suspended"]).default("active"),
    extra_permissions: z.array(z.string()).max(40).optional(),
    revoked_permissions: z.array(z.string()).max(40).optional(),
  }),
  "staff.resetPin": z.object({ staff_id: idString }),
  "staff.unlock": z.object({ staff_id: idString }),
  "staff.language": z.object({ language: z.enum(["en", "kn", "hi"]) }),
  "staff.rename": z.object({ display_name: z.string().trim().min(2).max(40).regex(/^[\p{L}\p{M}][\p{L}\p{M}\p{N} .'\u2019\u200c\u200d-]*$/u, "Use letters, numbers and spaces only.") }),
  "staff.appearance": z.object({ look: z.enum(LOOK_NAMES), mode: z.enum(MODES), titles: z.enum(TITLES), motion: z.enum(MOTIONS), picture: z.enum(PICTURES) }),
  "staff.changePin": z.object({ current_pin: z.string().regex(/^\d{6}$/), new_pin: z.string().regex(/^\d{6}$/) }),
  "device.remove": z.object({ device_id: idString }),
  "branch.upsert": z.object({ branch_id: idString.optional(), branch_code: z.string().trim().toUpperCase().regex(/^[A-Z][A-Z0-9]{1,5}$/), branch_name: z.string().trim().min(2).max(120), city: z.string().trim().max(80).optional(), timezone: z.string().trim().min(3).max(60), workbook_id: z.string().trim().max(120).optional().or(z.literal("")), status: z.enum(["active", "inactive"]).default("active") }),
  "rolePermissions.update": z.object({ role: z.enum(ROLES), permissions: z.array(z.string()).max(60) }),
  "archive.export": z.object({ before_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), tabs: z.array(z.string()).min(1).max(20) }),
} as const;

export type OperationType = keyof typeof OPERATION_SCHEMAS;
export const OPERATION_TYPES = Object.keys(OPERATION_SCHEMAS) as OperationType[];

/** Operations a device may queue while offline. Custody changes and approvals are excluded. */
export const OFFLINE_ALLOWED: ReadonlySet<OperationType> = new Set<OperationType>([
  "laundry.intake.submitRoom",
  "laundry.return.submitRoom",
  "laundry.lost.report",
  "parcel.register",
]);

export const clockSchema = clock;

export const SETTING_KEYS = {
  laundry_collection_days: { label: "Laundry collection days", help: "Informational. Days differ by branch; list the days your branch collects (e.g. Mon, Wed, Fri).", type: "text" },
  laundry_turnaround_hours: { label: "Usual laundry turnaround (hours)", help: "Usually about two days; can take longer. Used only for expected-return reminders.", type: "number" },
  parcel_transfer_cutoff: { label: "Last time to send parcels to the parcel room", help: "Parcels that arrive later are ready the next day.", type: "clock" },
  parcel_collection_start: { label: "Students can collect from", help: "Start of the daily collection time.", type: "clock" },
  parcel_collection_end: { label: "Students can collect until", help: "Parcels not collected stay safe in the room and show up the next day.", type: "clock" },
  gate_locations: { label: "Gate locations", help: "Comma-separated names of receiving points (for example the security gate).", type: "text" },
  correction_window_minutes: { label: "Correction window (minutes)", help: "Confirmed at 15 minutes. Ordinary entries can be corrected by their author inside this window.", type: "number" },
  staff_handover_requires_acceptance: { label: "Staff must accept handed-over parcels", help: "Off (confirmed): the parcel room records the handover and the staff member is informed.", type: "bool" },
  lost_clothes_days: { label: "Keep lost-clothes reports (days)", help: "Confirmed: 30 days. Unresolved reports then expire (hidden; the audit history keeps them).", type: "number" },
  photo_retention_days: { label: "Delete parcel photos after collection (days)", help: "Confirmed: 90 days after collection, unless a supervisor places a dispute hold.", type: "number" },
  working_hours: { label: "Usual working hours", help: "For example 6:00 am – 10:00 pm. Sign-ins outside these hours alert the admin (gate staff excluded). Leave empty to turn off.", type: "text" },
} as const;

export type SettingKey = keyof typeof SETTING_KEYS;

export const DEFAULT_SETTINGS: Record<SettingKey, string> = {
  laundry_collection_days: "",
  laundry_turnaround_hours: "48",
  parcel_transfer_cutoff: "",
  parcel_collection_start: "",
  parcel_collection_end: "",
  gate_locations: "Security gate",
  correction_window_minutes: "15",
  staff_handover_requires_acceptance: "false",
  lost_clothes_days: "30",
  photo_retention_days: "90",
  working_hours: "",
};
