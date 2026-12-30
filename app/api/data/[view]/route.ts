import { AppError } from "@/lib/server/errors";
import { route } from "@/lib/server/http";
import { branchSettings, can, requirePermission, resolveBranch, actorFromStaff, rolePermissions } from "@/lib/server/auth/actor";
import * as Q from "@/lib/server/queries";
import { percentile } from "@/lib/server/sheets/executor";
import { DEFAULT_SETTINGS, SETTING_KEYS } from "@/lib/shared/validation";
import { localDateKey } from "@/lib/shared/time";
import { PERMISSIONS, ROLE_LABEL, ROLES } from "@/lib/shared/permissions";
import { ARCHIVABLE } from "@/lib/server/sheets/schema";
import { num, str } from "@/lib/server/ops/types";

/**
 * Read API. Every view is computed from the server's committed read model and filtered by the
 * signed-in actor's permissions and branch scope. A branch query parameter is honoured only
 * for staff with central scope (resolveBranch).
 */
const noticeWindow = (s: { parcel_collection_start: string; parcel_collection_end: string }) => ({ start: s.parcel_collection_start, end: s.parcel_collection_end });

export const GET = route(async ({ req, actor, runtime }) => {
  const url = new URL(req.url);
  const view = url.pathname.split("/").pop() ?? "";
  const q = (k: string) => url.searchParams.get(k) ?? "";
  const branchId = resolveBranch(actor, q("branch") || null);
  const { store } = await runtime.branch(branchId);

  switch (view) {
    case "dashboard":
      requirePermission(actor, "dashboard.view");
      return Q.dashboard(runtime, store, actor);
    case "pending": {
      requirePermission(actor, "dashboard.view");
      const names = Q.staffNames(runtime);
      return {
        tasks: Q.pendingTasks(runtime, store, actor),
        exceptions: can(actor, "exceptions.review") ? store.all("Exceptions").filter((e) => e.status !== "resolved").reverse().map((e) => ({ id: str(e.exception_id), kind: str(e.kind), record_type: str(e.record_type), record_id: str(e.record_id), summary: str(e.summary), detail: JSON.parse(str(e.detail_json) || "{}"), status: str(e.status), raised_at: str(e.raised_at), raised_by: names.get(str(e.raised_by)) ?? "", note: str(e.note) })) : [],
        conflicts: can(actor, "conflicts.resolve") ? store.all("SyncConflicts").filter((c) => c.status === "open").map((c) => ({ id: str(c.conflict_id), op_type: str(c.op_type), record_id: str(c.record_id), server: JSON.parse(str(c.server_value_json) || "{}"), client: JSON.parse(str(c.client_value_json) || "{}"), submitted_by: names.get(str(c.submitted_by)) ?? "", client_created_at: str(c.client_created_at), detected_at: str(c.detected_at) })) : [],
        notifications: Q.notificationsFor(store, actor),
      };
    }
    case "notifications":
      return Q.notificationsFor(store, actor);
    case "laundry-context":
      requirePermission(actor, "laundry.view", "laundry.intake", "laundry.return");
      return Q.laundryContext(store);
    case "cycle":
      requirePermission(actor, "laundry.view", "laundry.intake", "laundry.return");
      return Q.cycleProgress(store, q("id"));
    case "cycles":
      requirePermission(actor, "laundry.view");
      return store.all("LaundryCycles").slice().reverse().slice(0, 60).map((c) => ({ cycle_id: str(c.cycle_id), label: str(c.label), status: str(c.status), collection_date: str(c.collection_date), expected_return_date: str(c.expected_return_date), closed_at: str(c.closed_at) }));
    case "room":
      requirePermission(actor, "laundry.intake", "laundry.return", "laundry.view");
      return Q.roomEntries(runtime, store, actor, q("cycle"), q("room"));
    case "student":
      requirePermission(actor, "students.view");
      return Q.studentLookup(store, q("member"));
    case "intake-status":
      requirePermission(actor, "laundry.return", "laundry.view");
      return Q.intakeStatus(store, q("cycle"), q("member"));
    case "return-check": {
      // Blind comparison: tells the worker lower / higher / match without revealing the recorded count.
      requirePermission(actor, "laundry.return");
      const status = Q.intakeStatus(store, q("cycle"), q("member"));
      if (!status || !status.has_intake) return { result: "no_intake" };
      if (status.returned) return { result: "already_returned" };
      const intake = store.get("LaundryIntake", status.intake_id);
      const counted = Number(q("count"));
      if (!Number.isInteger(counted) || counted < 0) return { result: "invalid" };
      const recorded = num(intake?.count);
      return { result: counted === recorded ? "match" : counted < recorded ? "lower" : "higher", room: status.room };
    }
    case "students-cache": {
      // Compact Member-ID directory for offline validation on the device (cleared at sign-out).
      requirePermission(actor, "laundry.intake", "laundry.return", "parcel.register");
      return store.all("Students").filter((s) => s.status === "active").map((s) => [str(s.member_id), str(s.display_name), str(s.room)]);
    }
    case "parcels":
      requirePermission(actor, "parcel.view");
      return Q.parcelQueues(runtime, store);
    case "parcel-notice":
      requirePermission(actor, "parcel.view");
      return { ...Q.parcelNotice(store), window: noticeWindow(branchSettings(runtime, branchId)) };
    case "parcels-member":
      requirePermission(actor, "parcel.collect", "parcel.view");
      return Q.parcelsForMember(runtime, store, q("member"));
    case "parcel":
      requirePermission(actor, "parcel.view");
      return Q.parcelDetail(runtime, store, q("id"));
    case "transfers":
      requirePermission(actor, "parcel.batch.create", "parcel.batch.carry", "parcel.batch.accept", "parcel.handover", "parcel.handover.receive");
      return Q.transfers(runtime, store, actor);
    case "search":
      return Q.search(runtime, store, actor, q("q"));
    case "member":
      requirePermission(actor, "students.view");
      return Q.memberHistory(runtime, store, actor, q("id"));
    case "activity":
      requirePermission(actor, "dashboard.view");
      return Q.activity(runtime, store, actor, { mine: q("mine") === "1" || !can(actor, "audit.view", "reports.view"), limit: Math.min(200, Number(q("limit")) || 60), before: q("before") || undefined, q: q("q") || undefined });
    case "audit":
      requirePermission(actor, "audit.view");
      return Q.activity(runtime, store, actor, { limit: Math.min(500, Number(q("limit")) || 200), before: q("before") || undefined, q: q("q") || undefined });
    case "reports": {
      requirePermission(actor, "reports.view");
      const today = localDateKey(Date.now(), actor.timeZone);
      return Q.reports(runtime, store, actor, q("from") || today, q("to") || today);
    }
    case "students": {
      requirePermission(actor, "students.view");
      const term = q("q").toLowerCase();
      const floors = new Map(store.all("Floors").map((f) => [str(f.floor_id), str(f.label)]));
      const all = store.all("Students").filter((s) => !term || str(s.member_id).toLowerCase().includes(term) || str(s.display_name).toLowerCase().includes(term) || str(s.room).toLowerCase() === term);
      return {
        total: all.length,
        students: all.slice(0, 300).map((s) => ({ student_id: str(s.student_id), member_id: str(s.member_id), display_name: str(s.display_name), room: str(s.room), floor_id: str(s.floor_id), floor: floors.get(str(s.floor_id)) ?? "", status: str(s.status), version: num(s.version), updated_at: str(s.updated_at) })),
        floors: store.all("Floors").filter((f) => f.status === "active").map((f) => ({ floor_id: str(f.floor_id), label: str(f.label) })),
        imports: store.all("ImportHistory").slice(-10).reverse().map((i) => ({ import_id: str(i.import_id), file_name: str(i.file_name), created_at: str(i.created_at), total: num(i.rows_total), created: num(i.rows_created), updated: num(i.rows_updated), rejected: num(i.rows_rejected) })),
      };
    }
    case "staff": {
      requirePermission(actor, "staff.view", "staff.manage", "staff.manage.central");
      const rows = runtime.central.all("Staff").filter((s) => actor.allBranches || s.branch_id === actor.branchId);
      return {
        staff: rows.map((s) => ({ staff_id: str(s.staff_id), login_id: str(s.login_id), display_name: str(s.display_name), email: str(s.email), branch_id: str(s.branch_id), role: str(s.role), role_label: ROLE_LABEL[s.role as keyof typeof ROLE_LABEL] ?? str(s.role), status: str(s.status), extra_permissions: str(s.extra_permissions), revoked_permissions: str(s.revoked_permissions), last_login_at: str(s.last_login_at), locked: Date.parse(str(s.locked_until)) > Date.now(), must_change_password: str(s.must_change_password) === "true" })),
        roles: ROLES.map((r) => ({ role: r, label: ROLE_LABEL[r], permissions: rolePermissions(runtime, r) })),
        branches: runtime.central.all("Branches").filter((b) => actor.allBranches || b.branch_id === actor.branchId).map((b) => ({ branch_id: str(b.branch_id), name: str(b.branch_name), code: str(b.branch_code) })),
        permissions: Object.entries(PERMISSIONS).map(([key, label]) => ({ key, label })),
        canManage: can(actor, "staff.manage", "staff.manage.central"),
        central: can(actor, "staff.manage.central"),
      };
    }
    case "settings": {
      requirePermission(actor, "settings.view", "settings.branch.manage", "settings.central.manage");
      const values = branchSettings(runtime, branchId);
      return {
        branch: runtime.central.get("Branches", branchId),
        values,
        defaults: DEFAULT_SETTINGS,
        definitions: SETTING_KEYS,
        floors: store.all("Floors").sort((a, b) => num(a.sort_order) - num(b.sort_order)).map((f) => ({ floor_id: str(f.floor_id), label: str(f.label), sort_order: num(f.sort_order), status: str(f.status) })),
        branches: can(actor, "settings.central.manage") ? runtime.central.all("Branches") : [],
        canEdit: can(actor, "settings.branch.manage"),
        canCentral: can(actor, "settings.central.manage"),
        archivable: Object.keys(ARCHIVABLE),
        archives: store.all("ArchiveManifest").slice(-20).reverse(),
        canArchive: can(actor, "archive.run"),
      };
    }
    case "system": {
      requirePermission(actor, "settings.central.manage", "audit.view");
      const m = runtime.exec.metrics;
      const branches = runtime.loadedBranches();
      return {
        storage: runtime.config.storage,
        lease: runtime.lease.status(),
        sheets: { ...m, latencies: undefined, p50: percentile(m.latencies, 50), p95: percentile(m.latencies, 95), p99: percentile(m.latencies, 99), budget: runtime.exec.budget(), circuit: runtime.exec.circuit() },
        writers: [
          { name: "central", ...runtime.centralWriter.metrics, queueWaitMs: undefined, waitP95: percentile(runtime.centralWriter.metrics.queueWaitMs, 95) },
          ...branches.map((b) => ({ name: b.branchId, ...b.writer.metrics, queueWaitMs: undefined, waitP95: percentile(b.writer.metrics.queueWaitMs, 95), cells: b.store.cellEstimate(), loadedAt: new Date(b.store.loadedAt).toISOString(), protected: b.store.protected_ })),
        ],
        photos: await runtime.photos.health(),
        startedAt: new Date(runtime.startedAt).toISOString(),
        cellLimitNote: "Google Sheets allows up to 20 million cells or 100 MB per spreadsheet; archive before a branch workbook passes ~5 million.",
      };
    }
    case "staff-work": {
      requirePermission(actor, "reports.view");
      const today = localDateKey(Date.now(), actor.timeZone);
      return Q.staffWork(runtime, store, actor, q("from") || today, q("to") || today);
    }
    case "lost-clothes":
      requirePermission(actor, "laundry.view", "laundry.return", "laundry.cycle.manage");
      return Q.lostClothes(runtime, store, q("status") || "open");
    case "devices": // the signed-in person's own trusted devices
      return runtime.central
        .all("TrustedDevices")
        .filter((d) => d.staff_id === actor.staffId && d.status === "active")
        .map((d) => ({ device_id: str(d.device_id), label: str(d.label), last_seen_at: str(d.last_seen_at), current: d.device_id === actor.deviceId }))
        .sort((a, b) => Number(b.current) - Number(a.current) || b.last_seen_at.localeCompare(a.last_seen_at));
    case "receivers":
      requirePermission(actor, "parcel.handover");
      return runtime.central.all("Staff").map((s) => actorFromStaff(runtime, s)).filter((a) => a && a.branchId === branchId && a.permissions.has("parcel.handover.receive")).map((a) => ({ staff_id: a!.staffId, name: a!.name }));
    default:
      throw new AppError(404, "UNKNOWN_VIEW", "Unknown view.", { retryable: false });
  }
});
