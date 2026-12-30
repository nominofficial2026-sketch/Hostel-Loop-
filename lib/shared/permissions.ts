/**
 * Roles and granular permissions.
 *
 * Roles are only bundles of permissions. Every server check is made against a permission,
 * never against a role name. The default bundles below are seeded into the central
 * RolePermissions tab; a Central Super Admin can change them there through the app, and the
 * server always reads the stored mapping (code defaults are used only for an empty tab).
 */

export const PERMISSIONS = {
  "dashboard.view": "See the dashboard and own work",
  "laundry.view": "See laundry cycles, rooms and outstanding quantities",
  "laundry.intake": "Record laundry intake",
  "laundry.return": "Record laundry returns",
  "laundry.cycle.manage": "Open and close laundry cycles",
  "parcel.view": "See parcels and custody history",
  "parcel.register": "Register parcels at the security gate",
  "parcel.batch.create": "Create gate-to-room transfer batches",
  "parcel.batch.carry": "Take parcels from the gate and bring them to the parcel room",
  "parcel.batch.accept": "Accept transfer batches into the parcel room",
  "parcel.collect": "Hand parcels to students",
  "parcel.handover": "Hand parcels from the parcel room to staff, and receive them back",
  "parcel.handover.receive": "Accept parcels handed over by the parcel room",
  "corrections.ordinary": "Correct own ordinary entries inside the correction window",
  "corrections.override": "Correct any ordinary entry at any time, with a reason (supervisors and admins)",
  "exceptions.review": "See and annotate exceptions and discrepancies",
  "conflicts.resolve": "Approve the physically verified result of an offline conflict",
  "students.view": "Look up students",
  "students.edit": "Add or update single student records",
  "students.import": "Bulk import students",
  "staff.view": "See staff in the branch",
  "staff.manage": "Create and update branch staff (non-central roles)",
  "staff.manage.central": "Create and update staff in any branch, including central roles",
  "settings.view": "See branch settings",
  "settings.branch.manage": "Change branch settings, floors and schedules",
  "settings.central.manage": "Manage branches and role permission mappings",
  "reports.view": "See reports",
  "audit.view": "See the audit log",
  "archive.run": "Run verified archive exports",
  "branch.all": "Work across every branch (central scope)",
} as const;

export type Permission = keyof typeof PERMISSIONS;
const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];

/**
 * Hands-on jobs. Managers watch the work and settle problems, but never record it themselves,
 * so none of these are in a manager's bundle, including the top admin's.
 */
export const HANDS_ON: readonly Permission[] = [
  "laundry.intake", "laundry.return",
  "parcel.register", "parcel.batch.create", "parcel.batch.carry", "parcel.batch.accept",
  "parcel.collect", "parcel.handover", "parcel.handover.receive",
];

export const ROLES = [
  "central_super_admin",
  "branch_admin",
  "hostel_supervisor",
  "laundry_supervisor",
  "laundry_operator",
  "warden",
  "security_gate_operator",
  "parcel_room_operator",
  "auditor",
] as const;

export type Role = (typeof ROLES)[number];

export const CENTRAL_ROLES: readonly Role[] = ["central_super_admin"];

export const ROLE_LABEL: Record<Role, string> = {
  central_super_admin: "Central Super Admin",
  branch_admin: "Branch Admin",
  hostel_supervisor: "Hostel Supervisor",
  laundry_supervisor: "Laundry Supervisor",
  laundry_operator: "Laundry Operator",
  warden: "Warden",
  security_gate_operator: "Security Gate Operator",
  parcel_room_operator: "Parcel Room Operator",
  auditor: "Read-only Auditor",
};

const VIEW_ALL: Permission[] = [
  "dashboard.view",
  "laundry.view",
  "parcel.view",
  "students.view",
  "staff.view",
  "settings.view",
  "reports.view",
  "audit.view",
];

export const DEFAULT_ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  central_super_admin: ALL_PERMISSIONS.filter((p) => !HANDS_ON.includes(p)),
  branch_admin: [
    ...VIEW_ALL,
    "laundry.cycle.manage",
    "exceptions.review",
    "conflicts.resolve",
    "corrections.ordinary",
    "corrections.override",
    "students.edit",
    "students.import",
    "staff.manage",
    "settings.branch.manage",
    "archive.run",
  ],
  hostel_supervisor: [
    "dashboard.view",
    "laundry.view",
    "laundry.cycle.manage",
    "parcel.view",
    "corrections.ordinary",
    "corrections.override",
    "exceptions.review",
    "conflicts.resolve",
    "students.view",
    "students.edit",
    "staff.view",
    "settings.view",
    "reports.view",
    "audit.view",
  ],
  laundry_supervisor: [
    "dashboard.view",
    "laundry.view",
    "laundry.cycle.manage",
    "corrections.ordinary",
    "corrections.override",
    "exceptions.review",
    "students.view",
    "reports.view",
  ],
  // The laundry worker counts aloud and the warden types the number (confirmed), so workers only see progress.
  laundry_operator: ["dashboard.view", "laundry.view", "students.view"],
  // Wardens record laundry in and out, and bring parcels from the gate to the parcel room.
  warden: ["dashboard.view", "laundry.view", "laundry.intake", "laundry.return", "corrections.ordinary", "students.view", "parcel.view", "parcel.batch.carry", "parcel.batch.accept"],
  security_gate_operator: [
    "dashboard.view",
    "parcel.view",
    "parcel.register",
    "parcel.batch.create",
    "parcel.handover.receive",
    "corrections.ordinary",
    "students.view",
  ],
  parcel_room_operator: [
    "dashboard.view",
    "parcel.view",
    "parcel.batch.accept",
    "parcel.collect",
    "parcel.handover",
    "parcel.handover.receive",
    "corrections.ordinary",
    "students.view",
  ],
  auditor: [...VIEW_ALL],
};

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}

export function isPermission(value: unknown): value is Permission {
  return typeof value === "string" && value in PERMISSIONS;
}

export function parsePermissionList(value: unknown): Permission[] {
  return String(value ?? "")
    .split(/[\s,]+/)
    .map((p) => p.trim())
    .filter(isPermission);
}

/** Effective permissions = role bundle + explicit grants − explicit revocations. */
export function effectivePermissions(input: {
  roleBundle: readonly Permission[];
  extra?: readonly Permission[];
  revoked?: readonly Permission[];
}): Set<Permission> {
  const set = new Set<Permission>(input.roleBundle);
  for (const p of input.extra ?? []) set.add(p);
  for (const p of input.revoked ?? []) set.delete(p);
  return set;
}

/** Sidebar entries. Each entry is shown only when the actor holds one of `any`. */
interface NavEntry {
  key: string;
  href: string;
  icon: string;
  group: "overview" | "operations" | "records" | "management";
  any: Permission[];
}

export const NAV: NavEntry[] = [
  { key: "nav.dashboard", href: "/dashboard", icon: "LayoutGrid", group: "overview", any: ["dashboard.view"] },
  { key: "nav.myWork", href: "/my-work", icon: "ListChecks", group: "overview", any: ["dashboard.view"] },
  { key: "nav.pending", href: "/pending", icon: "Inbox", group: "overview", any: ["dashboard.view"] },
  { key: "nav.laundry", href: "/laundry", icon: "Shirt", group: "operations", any: ["laundry.intake", "laundry.return", "laundry.view"] },
  { key: "nav.parcels", href: "/parcels", icon: "Package", group: "operations", any: ["parcel.register", "parcel.collect", "parcel.view"] },
  { key: "nav.transfers", href: "/transfers", icon: "ArrowLeftRight", group: "operations", any: ["parcel.batch.create", "parcel.batch.carry", "parcel.batch.accept", "parcel.handover", "parcel.handover.receive"] },
  { key: "nav.search", href: "/search", icon: "Search", group: "records", any: ["students.view", "parcel.view", "laundry.view"] },
  { key: "nav.activity", href: "/activity", icon: "History", group: "records", any: ["dashboard.view"] },
  { key: "nav.students", href: "/admin/students", icon: "Users", group: "management", any: ["students.edit", "students.import"] },
  { key: "nav.staff", href: "/admin/staff", icon: "UserCog", group: "management", any: ["staff.manage", "staff.manage.central", "staff.view"] },
  { key: "nav.settings", href: "/admin/settings", icon: "SlidersHorizontal", group: "management", any: ["settings.branch.manage", "settings.central.manage", "settings.view"] },
  { key: "nav.reports", href: "/admin/reports", icon: "BarChart3", group: "management", any: ["reports.view"] },
  { key: "nav.audit", href: "/admin/audit", icon: "ScrollText", group: "management", any: ["audit.view"] },
];
