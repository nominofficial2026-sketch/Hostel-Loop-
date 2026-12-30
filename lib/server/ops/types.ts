import type { Permission } from "@/lib/shared/permissions";
import type { OperationType, SettingKey } from "@/lib/shared/validation";
import type { Actor } from "../auth/actor";
import type { Rec, Tx } from "../db/store";
import type { Runtime } from "../runtime";

export type Origin = "online" | "offline";

export interface OpContext {
  runtime: Runtime;
  actor: Actor;
  branchId: string;
  branchCode: string;
  timeZone: string;
  settings: Record<SettingKey, string>;
  operationId: string;
  opType: OperationType;
  origin: Origin;
  clientCreatedAt: string;
  now: number;
  nowIso: string;
}

export interface Effects {
  audit(action: string, recordType: string, recordId: string, before: unknown, after: unknown, detail?: string): void;
  /** audience: a permission, or "staff:<staff_id>" for one person. */
  notify(n: { audience: Permission | `staff:${string}`; kind: string; title: string; body: string; recordType?: string; recordId?: string; dedupeKey?: string }): void;
  resolveNotifications(dedupeKey: string): void;
  raiseException(e: { kind: string; recordType: string; recordId: string; summary: string; detail?: unknown }): string;
}

export interface OpHandler<P = unknown, Prep = unknown, R = unknown> {
  scope: "branch" | "central";
  /** The actor needs at least one of these permissions. */
  permission: Permission[];
  /** Async work outside the write lock (hashing, photo checks). Must be idempotent. */
  prepare?: (ctx: OpContext, payload: P) => Promise<Prep>;
  run: (ctx: OpContext, tx: Tx, payload: P, fx: Effects, prepared: Prep) => R;
}

export interface OpResult<R = unknown> {
  status: "applied" | "replayed" | "conflict";
  operation_id: string;
  result: R;
}

export const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

export const str = (v: unknown): string => (v === null || v === undefined ? "" : String(v));

export function pick(rec: Rec | undefined, keys: string[]): Record<string, unknown> | null {
  if (!rec) return null;
  const out: Record<string, unknown> = {};
  for (const k of keys) out[k] = rec[k];
  return out;
}
