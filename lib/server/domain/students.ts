import { normaliseMemberId, normaliseRoom } from "@/lib/shared/validation";
import type { Rec, Tx } from "../db/store";
import { AppError } from "../errors";
import { canonicalJson, newId, sha256 } from "../ids";
import type { OpHandler } from "../ops/types";
import { num, pick, str } from "../ops/types";

const STUDENT_FIELDS = ["member_id", "display_name", "room", "floor_id", "status"];

interface ImportRow {
  member_id: string;
  display_name: string;
  room?: string;
  floor?: string;
  status?: string;
}

interface ImportPlanItem {
  line: number;
  action: "create" | "update" | "unchanged" | "reject";
  member_id: string;
  reason?: string;
  student_id?: string;
  version?: number;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown>;
}

type Reader = { all: (tab: string) => Rec[] };

/**
 * Builds the preview of a student import. Nothing is written. The same function runs again
 * at commit time and the commit is refused if the plan hash changed (someone edited the
 * directory in between), so an administrator always confirms exactly what will be applied.
 */
export function planImport(reader: Reader, rows: ImportRow[]): { items: ImportPlanItem[]; hash: string; summary: Record<string, number> } {
  const floors = reader.all("Floors").filter((f) => f.status === "active");
  const byMember = new Map(reader.all("Students").map((s) => [str(s.member_id), s]));
  const seen = new Set<string>();
  const items: ImportPlanItem[] = rows.map((row, index) => {
    const line = index + 2; // header is line 1
    const memberId = normaliseMemberId(row.member_id);
    if (!memberId) return { line, action: "reject", member_id: str(row.member_id), reason: "Member ID is missing or not valid." };
    if (seen.has(memberId)) return { line, action: "reject", member_id: memberId, reason: "Member ID appears more than once in this file." };
    seen.add(memberId);
    const name = str(row.display_name).trim().replace(/\s+/g, " ");
    if (!name) return { line, action: "reject", member_id: memberId, reason: "Name is missing." };
    if (name.length > 120) return { line, action: "reject", member_id: memberId, reason: "Name is longer than 120 characters." };
    let room = "";
    if (str(row.room).trim()) {
      const r = normaliseRoom(row.room);
      if (!r) return { line, action: "reject", member_id: memberId, reason: "Room is not valid (1–12 letters/digits)." };
      room = r;
    }
    let floorId = "";
    if (str(row.floor).trim()) {
      const f = floors.find((x) => str(x.label).toLowerCase() === str(row.floor).trim().toLowerCase());
      if (!f) return { line, action: "reject", member_id: memberId, reason: `Floor "${row.floor}" is not configured for this branch.` };
      floorId = str(f.floor_id);
    }
    const statusRaw = str(row.status).trim().toLowerCase() || "active";
    if (statusRaw !== "active" && statusRaw !== "inactive") return { line, action: "reject", member_id: memberId, reason: "Status must be active or inactive." };
    const after = { member_id: memberId, display_name: name, room, floor_id: floorId, status: statusRaw };
    const existing = byMember.get(memberId);
    if (!existing) return { line, action: "create", member_id: memberId, after };
    const before = pick(existing, STUDENT_FIELDS);
    const same = STUDENT_FIELDS.every((k) => str(existing[k]) === str((after as Record<string, unknown>)[k]));
    return { line, action: same ? "unchanged" : "update", member_id: memberId, student_id: str(existing.student_id), version: num(existing.version), before, after };
  });
  const summary = { total: items.length, create: 0, update: 0, unchanged: 0, reject: 0 };
  for (const i of items) summary[i.action] += 1;
  return { items, hash: sha256(canonicalJson(items)), summary };
}

export const importCommit: OpHandler<{ file_name: string; preview_hash: string; rows: ImportRow[] }> = {
  scope: "branch",
  permission: ["students.import"],
  run(ctx, tx, p, fx) {
    const plan = planImport({ all: (t) => tx.all(t) }, p.rows);
    if (plan.hash !== p.preview_hash) {
      throw new AppError(409, "PREVIEW_OUTDATED", "The student directory changed after the preview. Preview the file again before importing.", { retryable: false });
    }
    const importId = newId("imp");
    for (const item of plan.items) {
      if (item.action === "create") {
        const rec = tx.insert("Students", { student_id: newId("stu"), ...item.after, source: `import:${importId}`, created_at: ctx.nowIso, created_by: ctx.actor.staffId, updated_at: ctx.nowIso, updated_by: ctx.actor.staffId });
        fx.audit("student.created", "Student", str(rec.student_id), null, item.after, `import ${importId} line ${item.line}`);
      } else if (item.action === "update") {
        tx.update("Students", item.student_id!, { ...item.after, updated_at: ctx.nowIso, updated_by: ctx.actor.staffId }, item.version);
        // The audit event keeps the original values: imports never silently overwrite history.
        fx.audit("student.updated", "Student", item.student_id!, item.before, item.after, `import ${importId} line ${item.line}`);
      }
    }
    tx.insert("ImportHistory", {
      import_id: importId,
      kind: "students",
      file_name: p.file_name,
      rows_total: plan.summary.total,
      rows_created: plan.summary.create,
      rows_updated: plan.summary.update,
      rows_unchanged: plan.summary.unchanged,
      rows_rejected: plan.summary.reject,
      actor_id: ctx.actor.staffId,
      created_at: ctx.nowIso,
      operation_id: ctx.operationId,
      summary_json: JSON.stringify(plan.items.filter((i) => i.action === "reject").slice(0, 200)),
    });
    return { import_id: importId, summary: plan.summary };
  },
};

export const upsert: OpHandler<{ student_id?: string; member_id: string; display_name: string; room?: string; floor_id?: string; status: "active" | "inactive"; expected_version?: number }> = {
  scope: "branch",
  permission: ["students.edit"],
  run(ctx, tx, p, fx) {
    const room = p.room ? normaliseRoom(p.room) : "";
    if (p.room && !room) throw new AppError(422, "VALIDATION_ERROR", "Room is not valid.", { retryable: false });
    if (p.floor_id) {
      const f = tx.get("Floors", p.floor_id);
      if (!f || f.status !== "active") throw new AppError(422, "FLOOR_NOT_FOUND", "Choose a floor from this branch.", { retryable: false });
    }
    const clash = (tx as Tx).find("Students", (s) => s.member_id === p.member_id && s.student_id !== p.student_id);
    if (clash) throw new AppError(409, "MEMBER_ID_EXISTS", "Another student in this branch already has this Member ID.", { retryable: false });
    const values = { member_id: p.member_id, display_name: p.display_name, room: room ?? "", floor_id: p.floor_id ?? "", status: p.status };
    if (p.student_id) {
      const before = tx.get("Students", p.student_id);
      if (!before) throw new AppError(404, "NOT_FOUND", "Student not found.", { retryable: false });
      const after = tx.update("Students", p.student_id, { ...values, updated_at: ctx.nowIso, updated_by: ctx.actor.staffId }, p.expected_version);
      fx.audit("student.updated", "Student", p.student_id, pick(before, STUDENT_FIELDS), pick(after, STUDENT_FIELDS));
      return { student_id: p.student_id };
    }
    const rec = tx.insert("Students", { student_id: newId("stu"), ...values, source: "manual", created_at: ctx.nowIso, created_by: ctx.actor.staffId, updated_at: ctx.nowIso, updated_by: ctx.actor.staffId });
    fx.audit("student.created", "Student", str(rec.student_id), null, values);
    return { student_id: rec.student_id };
  },
};
