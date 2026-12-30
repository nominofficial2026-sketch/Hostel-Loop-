/**
 * HOSTEL LOOP Google Sheets schema.
 *
 * One central control workbook + one operational workbook per branch. Column order is part of
 * the contract: the server validates every header before reading or writing and refuses to
 * write to a workbook whose headers or schema version differ. Records are identified by the
 * `id` column (stable prefixed IDs), never by row numbers.
 */

export const SCHEMA_VERSION = "3.4.0";

type TabMode = "append_only" | "mutable" | "key_value";

export interface TabDef {
  name: string;
  mode: TabMode;
  id: string;
  columns: readonly string[];
}

export const SYSTEM_META = "SystemMeta";
export const META_KEYS = ["schema_version", "workbook_kind", "branch_id", "lease_owner", "lease_token", "lease_expires_at", "lease_acquired_at"] as const;

const meta: TabDef = { name: SYSTEM_META, mode: "key_value", id: "meta_key", columns: ["meta_key", "meta_value"] };

const CENTRAL_TABS: readonly TabDef[] = [
  meta,
  { name: "SchemaVersions", mode: "append_only", id: "version_id", columns: ["version_id", "version", "applied_at", "applied_by", "notes"] },
  {
    name: "Branches",
    mode: "mutable",
    id: "branch_id",
    columns: ["branch_id", "branch_code", "branch_name", "city", "timezone", "workbook_id", "status", "created_at", "created_by", "updated_at", "version"],
  },
  {
    name: "Staff",
    mode: "mutable",
    id: "staff_id",
    columns: [
      "staff_id", "login_id", "display_name", "email", "branch_id", "role", "extra_permissions", "revoked_permissions",
      "preferred_language", "status", "auth_version", "failed_attempts", "locked_until", "last_login_at", "must_change_password",
      "created_at", "created_by", "updated_at", "version",
      "appearance", // 3.3.0: the person's own look (theme, dark mode, picture) as JSON
    ],
  },
  // 3.2.0: phones and computers where someone ticked "Trust this device". A row that is not "active" ends that sign-in.
  { name: "TrustedDevices", mode: "mutable", id: "device_id", columns: ["device_id", "staff_id", "label", "status", "created_at", "last_seen_at", "ended_at", "ended_by", "version"] },
  { name: "RolePermissions", mode: "mutable", id: "role", columns: ["role", "permissions", "updated_at", "updated_by", "version"] },
  { name: "BranchSettings", mode: "mutable", id: "setting_id", columns: ["setting_id", "branch_id", "setting_key", "setting_value", "updated_at", "updated_by", "version"] },
  {
    name: "CentralAudit",
    mode: "append_only",
    id: "event_id",
    columns: ["event_id", "occurred_at", "actor_id", "actor_role", "branch_id", "action", "record_type", "record_id", "before_json", "after_json", "operation_id", "detail"],
  },
  { name: "OperationReceipts", mode: "append_only", id: "operation_id", columns: ["operation_id", "op_type", "actor_id", "request_hash", "status", "result_json", "origin", "client_created_at", "created_at"] },
  { name: "ArchiveRegistry", mode: "append_only", id: "archive_id", columns: ["archive_id", "branch_id", "tab", "period_end", "row_count", "checksum_sha256", "file_ref", "created_at", "created_by"] },
];

/** Password hashes live in their own tab (optionally their own workbook, shared with no human). */
const CREDENTIAL_TABS: readonly TabDef[] = [
  meta,
  { name: "StaffCredentials", mode: "mutable", id: "staff_id", columns: ["staff_id", "password_hash", "updated_at", "version"] },
];

const BRANCH_TABS: readonly TabDef[] = [
  meta,
  { name: "Floors", mode: "mutable", id: "floor_id", columns: ["floor_id", "label", "sort_order", "status", "created_at", "updated_at", "version"] },
  {
    name: "Students",
    mode: "mutable",
    id: "student_id",
    columns: ["student_id", "member_id", "display_name", "room", "floor_id", "status", "source", "created_at", "created_by", "updated_at", "updated_by", "version"],
  },
  {
    name: "LaundryCycles",
    mode: "mutable",
    id: "cycle_id",
    columns: ["cycle_id", "label", "collection_date", "expected_return_date", "status", "opened_at", "opened_by", "closed_at", "closed_by", "notes", "updated_at", "version"],
  },
  {
    name: "LaundryRoomSessions",
    mode: "append_only",
    id: "session_id",
    columns: ["session_id", "cycle_id", "mode", "floor_id", "room", "staff_id", "submitted_at", "entries_submitted", "entries_pending", "total_count", "operation_id"],
  },
  {
    name: "LaundryIntake",
    mode: "mutable",
    id: "intake_id",
    columns: ["intake_id", "cycle_id", "member_id", "student_id", "floor_id", "room", "count", "status", "session_id", "recorded_at", "recorded_by", "operation_id", "updated_at", "version"],
  },
  {
    name: "LaundryReturns",
    mode: "append_only",
    id: "return_id",
    columns: ["return_id", "intake_id", "cycle_id", "member_id", "floor_id", "room", "returned_count", "session_id", "recorded_at", "recorded_by", "operation_id"],
  },
  {
    name: "Parcels",
    mode: "mutable",
    id: "parcel_id",
    columns: [
      "parcel_id", "recipient_member_id", "student_id", "gate_location", "received_at", "received_by", "photo_ref", "status",
      "available_from", "batch_id", "holder_staff_id", "handover_id", "collected_at", "collected_by", "collection_id", "origin",
      "operation_id", "updated_at", "version",
      // 3.1.0
      "label_text", "photo_hold", "photo_purged_at",
    ],
  },
  {
    name: "ParcelBatches",
    mode: "mutable",
    id: "batch_id",
    columns: [
      "batch_id", "origin_location", "destination", "parcel_ids", "outgoing_count", "created_at", "created_by",
      "receiving_count", "received_at", "received_by", "status", "attempts", "note", "updated_at", "version",
      "carrier_staff", "carried_at", "batch_no",
    ],
  },
  {
    name: "ParcelCustodyEvents",
    mode: "append_only",
    id: "event_id",
    columns: ["event_id", "parcel_id", "event_type", "from_location", "to_location", "from_staff", "to_staff", "recipient_member_id", "reference_id", "occurred_at", "recorded_by", "operation_id", "note"],
  },
  { name: "ParcelCollections", mode: "append_only", id: "collection_id", columns: ["collection_id", "member_id", "parcel_ids", "parcel_count", "collected_at", "staff_id", "operation_id"] },
  {
    name: "StaffHandovers",
    mode: "mutable",
    id: "handover_id",
    columns: ["handover_id", "parcel_ids", "from_staff", "to_staff", "status", "created_at", "accepted_at", "accepted_by", "note", "updated_at", "version"],
  },
  {
    name: "LostClothesReports",
    mode: "mutable",
    id: "report_id",
    columns: [
      "report_id", "cycle_id", "intake_id", "member_id", "floor_id", "room", "intake_count", "returned_count", "difference", "kind",
      "status", "reported_at", "reported_by", "resolved_at", "resolved_by", "resolution_note", "expires_at", "operation_id", "updated_at", "version",
    ],
  },
  {
    name: "Corrections",
    mode: "append_only",
    id: "correction_id",
    columns: ["correction_id", "record_type", "record_id", "field", "original_value", "corrected_value", "reason", "actor_id", "occurred_at", "operation_id"],
  },
  {
    name: "Exceptions",
    mode: "mutable",
    id: "exception_id",
    columns: ["exception_id", "kind", "record_type", "record_id", "summary", "detail_json", "status", "raised_at", "raised_by", "acknowledged_by", "acknowledged_at", "note", "updated_at", "version"],
  },
  {
    name: "SyncConflicts",
    mode: "mutable",
    id: "conflict_id",
    columns: [
      "conflict_id", "operation_id", "op_type", "record_type", "record_id", "server_value_json", "client_value_json", "submitted_by",
      "client_created_at", "detected_at", "status", "resolution", "verification_note", "resolved_by", "resolved_at", "updated_at", "version",
    ],
  },
  {
    name: "Notifications",
    mode: "mutable",
    id: "notification_id",
    columns: ["notification_id", "audience", "kind", "title", "body", "record_type", "record_id", "dedupe_key", "status", "created_at", "resolved_at", "version"],
  },
  {
    name: "AuditEvents",
    mode: "append_only",
    id: "event_id",
    columns: ["event_id", "occurred_at", "actor_id", "actor_role", "action", "record_type", "record_id", "before_json", "after_json", "operation_id", "origin", "detail"],
  },
  { name: "OperationReceipts", mode: "append_only", id: "operation_id", columns: ["operation_id", "op_type", "actor_id", "request_hash", "status", "result_json", "origin", "client_created_at", "created_at"] },
  {
    name: "ImportHistory",
    mode: "append_only",
    id: "import_id",
    columns: ["import_id", "kind", "file_name", "rows_total", "rows_created", "rows_updated", "rows_unchanged", "rows_rejected", "actor_id", "created_at", "operation_id", "summary_json"],
  },
  {
    name: "ArchiveManifest",
    mode: "append_only",
    id: "archive_id",
    columns: ["archive_id", "tab", "period_end", "row_count", "checksum_sha256", "file_ref", "verified_at", "created_by", "created_at", "status", "note"],
  },
];

export type WorkbookKind = "central" | "branch" | "credentials";

export function tabsFor(kind: WorkbookKind): readonly TabDef[] {
  return kind === "central" ? CENTRAL_TABS : kind === "branch" ? BRANCH_TABS : CREDENTIAL_TABS;
}

/** Append-only tabs that the archive procedure may export (time column used for eligibility). */
export const ARCHIVABLE: Record<string, string> = {
  AuditEvents: "occurred_at",
  ParcelCustodyEvents: "occurred_at",
  LaundryReturns: "recorded_at",
  LaundryRoomSessions: "submitted_at",
  ParcelCollections: "collected_at",
  Corrections: "occurred_at",
  OperationReceipts: "created_at",
};

/**
 * Additive migrations only: new tabs, and new columns appended at the END of existing tabs.
 * Existing rows and column positions never move, so older data stays valid. Applied by the
 * server at start-up (provisioning) and recorded in SchemaVersions.
 */
export const MIGRATIONS: Record<string, { to: string; kind: WorkbookKind; addTabs: string[]; addColumns: Record<string, string[]> }[]> = {
  "3.0.0": [
    { to: "3.1.0", kind: "branch", addTabs: ["LostClothesReports"], addColumns: { Parcels: ["label_text", "photo_hold", "photo_purged_at"] } },
    { to: "3.1.0", kind: "central", addTabs: [], addColumns: {} },
    { to: "3.1.0", kind: "credentials", addTabs: [], addColumns: {} },
  ],
  "3.1.0": [
    { to: "3.2.0", kind: "central", addTabs: ["TrustedDevices"], addColumns: {} },
    { to: "3.2.0", kind: "branch", addTabs: [], addColumns: {} },
    { to: "3.2.0", kind: "credentials", addTabs: [], addColumns: {} },
  ],
  "3.2.0": [
    { to: "3.3.0", kind: "central", addTabs: [], addColumns: { Staff: ["appearance"] } },
    { to: "3.3.0", kind: "branch", addTabs: [], addColumns: {} },
    { to: "3.3.0", kind: "credentials", addTabs: [], addColumns: {} },
  ],
  "3.3.0": [
    { to: "3.4.0", kind: "branch", addTabs: [], addColumns: { ParcelBatches: ["carrier_staff", "carried_at", "batch_no"] } },
    { to: "3.4.0", kind: "central", addTabs: [], addColumns: {} },
    { to: "3.4.0", kind: "credentials", addTabs: [], addColumns: {} },
  ],
};
