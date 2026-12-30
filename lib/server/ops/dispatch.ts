import "server-only";
import { z } from "zod";
import { OPERATION_SCHEMAS, OFFLINE_ALLOWED, type OperationType } from "@/lib/shared/validation";
import { branchInfo, branchSettings, can, resolveBranch, type Actor } from "../auth/actor";
import { AppError } from "../errors";
import { canonicalJson, newId, sha256 } from "../ids";
import type { Tx } from "../db/store";
import type { Runtime } from "../runtime";
import { HANDLERS } from "./registry";
import type { Effects, OpContext, OpResult, Origin } from "./types";

const inflight = new Map<string, Promise<OpResult>>();

export interface DispatchInput {
  operation_id: string;
  type: string;
  payload: unknown;
  origin?: Origin;
  client_created_at?: string;
  branch_id?: string;
}

const envelope = z.object({
  operation_id: z.string().regex(/^[A-Za-z0-9_-]{8,80}$/, "operation_id must be 8–80 URL-safe characters"),
  type: z.string(),
  payload: z.unknown(),
  origin: z.enum(["online", "offline"]).default("online"),
  client_created_at: z.string().max(40).optional(),
  branch_id: z.string().max(80).optional(),
});

function effects(ctx: OpContext, tx: Tx, scope: "branch" | "central"): Effects {
  return {
    audit(action, recordType, recordId, before, after, detail) {
      const base = {
        event_id: newId("aud"),
        occurred_at: ctx.nowIso,
        actor_id: ctx.actor.staffId,
        actor_role: ctx.actor.role,
        action,
        record_type: recordType,
        record_id: recordId,
        before_json: before === null || before === undefined ? "" : JSON.stringify(before).slice(0, 20000),
        after_json: after === null || after === undefined ? "" : JSON.stringify(after).slice(0, 20000),
        operation_id: ctx.operationId,
        detail: detail ?? "",
      };
      if (scope === "central") tx.insert("CentralAudit", { ...base, branch_id: ctx.branchId });
      else tx.insert("AuditEvents", { ...base, origin: ctx.origin });
    },
    notify(n) {
      if (scope !== "branch") return;
      if (n.dedupeKey && tx.find("Notifications", (r) => r.dedupe_key === n.dedupeKey && r.status === "open")) return;
      tx.insert("Notifications", {
        notification_id: newId("ntf"),
        audience: n.audience,
        kind: n.kind,
        title: n.title,
        body: n.body,
        record_type: n.recordType ?? "",
        record_id: n.recordId ?? "",
        dedupe_key: n.dedupeKey ?? "",
        status: "open",
        created_at: ctx.nowIso,
      });
    },
    resolveNotifications(dedupeKey) {
      if (scope !== "branch") return;
      for (const r of tx.filter("Notifications", (x) => x.dedupe_key === dedupeKey && x.status === "open")) {
        tx.update("Notifications", String(r.notification_id), { status: "resolved", resolved_at: ctx.nowIso });
      }
    },
    raiseException(e) {
      const existing = tx.find("Exceptions", (r) => r.kind === e.kind && r.record_id === e.recordId && r.status === "open");
      if (existing) {
        tx.update("Exceptions", String(existing.exception_id), { summary: e.summary, detail_json: JSON.stringify(e.detail ?? {}), updated_at: ctx.nowIso });
        return String(existing.exception_id);
      }
      const id = newId("exc");
      tx.insert("Exceptions", {
        exception_id: id,
        kind: e.kind,
        record_type: e.recordType,
        record_id: e.recordId,
        summary: e.summary,
        detail_json: JSON.stringify(e.detail ?? {}),
        status: "open",
        raised_at: ctx.nowIso,
        raised_by: ctx.actor.staffId,
        updated_at: ctx.nowIso,
      });
      return id;
    },
  };
}

/**
 * The one entry point for every mutation. It authenticates nothing itself (the route passes
 * the verified actor) but enforces: known operation type, permission, branch scope, payload
 * schema, offline eligibility, idempotency (operation receipts), and serialisation through
 * the branch or central writer.
 */
export async function dispatch(runtime: Runtime, actor: Actor, raw: DispatchInput): Promise<OpResult> {
  const env = envelope.safeParse(raw);
  if (!env.success) throw new AppError(400, "BAD_REQUEST", env.error.issues[0]?.message ?? "Invalid request.", { retryable: false });
  const { operation_id: operationId, origin } = env.data;
  const type = env.data.type as OperationType;
  const handler = HANDLERS[type];
  const schema = OPERATION_SCHEMAS[type];
  if (!handler || !schema) throw new AppError(400, "UNKNOWN_OPERATION", "Unknown operation.", { retryable: false });
  if (!can(actor, ...handler.permission)) throw new AppError(403, "FORBIDDEN", "You do not have permission for this action.", { retryable: false });
  if (actor.mustChangePassword && type !== "staff.changePin" && type !== "staff.language") {
    throw new AppError(403, "PASSWORD_CHANGE_REQUIRED", "Set your own PIN before continuing.", { retryable: false });
  }
  if (origin === "offline" && !OFFLINE_ALLOWED.has(type)) {
    throw new AppError(409, "ONLINE_ONLY", "This action changes custody or needs approval, so it must be done while online.", { retryable: false });
  }
  const parsed = (schema as z.ZodTypeAny).safeParse(env.data.payload);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new AppError(422, "VALIDATION_ERROR", issue ? `${issue.path.join(".") || "input"}: ${issue.message}` : "Invalid input.", { retryable: false });
  }
  const payload = parsed.data;
  const branchId = resolveBranch(actor, env.data.branch_id);
  const info = branchInfo(runtime, branchId);
  const requestHash = sha256(canonicalJson({ type, payload, branchId }));

  const key = `${branchId}:${operationId}`;
  const running = inflight.get(key);
  if (running) return running;

  const exec = (async (): Promise<OpResult> => {
    const target = handler.scope === "central" ? { store: runtime.central, writer: runtime.centralWriter } : await runtime.branch(branchId);
    const replay = (receipt: Record<string, unknown>): OpResult => {
      if (receipt.request_hash !== requestHash) throw new AppError(409, "IDEMPOTENCY_CONFLICT", "This operation ID was already used for different data.", { retryable: false });
      return { status: "replayed", operation_id: operationId, result: JSON.parse(String(receipt.result_json || "null")) };
    };
    const committed = target.store.get("OperationReceipts", operationId);
    if (committed) return replay(committed);

    const now = Date.now();
    const ctx: OpContext = {
      runtime,
      actor,
      branchId,
      branchCode: info.code,
      timeZone: info.timeZone,
      settings: branchSettings(runtime, branchId),
      operationId,
      opType: type,
      origin,
      clientCreatedAt: env.data.client_created_at ?? "",
      now,
      nowIso: new Date(now).toISOString(),
    };
    const prepared = handler.prepare ? await handler.prepare(ctx, payload) : undefined;

    return target.writer.submit((tx) => {
      const existing = tx.get("OperationReceipts", operationId);
      if (existing) return replay(existing);
      // Re-stamp time inside the serialised section so ordering matches commit order.
      ctx.now = Date.now();
      ctx.nowIso = new Date(ctx.now).toISOString();
      const fx = effects(ctx, tx, handler.scope);
      const raw = handler.run(ctx, tx, payload, fx, prepared) as Record<string, unknown> | null;
      const isConflict = !!(raw && typeof raw === "object" && raw.__conflict);
      // Secrets (one-time temporary passwords) are returned once and never stored in a receipt.
      const { __secret, __conflict, ...persisted } = (raw && typeof raw === "object" ? raw : { value: raw }) as Record<string, unknown>;
      void __conflict;
      const result = __secret ? { ...persisted, secret: __secret } : persisted;
      const stored = JSON.stringify(persisted);
      tx.insert("OperationReceipts", {
        operation_id: operationId,
        op_type: type,
        actor_id: actor.staffId,
        request_hash: requestHash,
        status: isConflict ? "conflict" : "applied",
        result_json: stored.length > 45000 ? JSON.stringify({ truncated: true }) : stored,
        origin,
        client_created_at: ctx.clientCreatedAt,
        created_at: ctx.nowIso,
      });
      return { status: isConflict ? "conflict" : "applied", operation_id: operationId, result } as OpResult;
    });
  })();

  inflight.set(key, exec);
  try {
    return await exec;
  } finally {
    inflight.delete(key);
  }
}
