"use client";

import { openDB, type IDBPDatabase } from "idb";
import { ApiError, apiGet, apiUpload, runOp, type OpOutcome } from "./api";

/**
 * Device-side offline layer (IndexedDB). It is NEVER the source of truth:
 *  - the outbox holds operations that have not been confirmed by the server yet,
 *  - the cache holds the last server responses so previously loaded work can be shown,
 * Both are encrypted with AES-GCM using a per-user key issued by the server after sign-in and
 * kept only in sessionStorage, and both are keyed by user. On sign-out the cache and the key
 * are removed, so the next person on a shared device cannot read the previous user's data.
 */

export type OutboxStatus = "saved_locally" | "pending" | "syncing" | "confirmed" | "conflict" | "failed";

export interface OutboxItem {
  operation_id: string;
  user_id: string;
  type: string;
  label: string;
  created_at: string;
  status: OutboxStatus;
  attempts: number;
  next_attempt_at: number;
  last_error: string;
  result_summary: string;
  iv: number[];
  data: ArrayBuffer; // encrypted {payload, photo?: ArrayBuffer}
}

type Plain = { payload: Record<string, unknown>; photo?: ArrayBuffer };

const DB_NAME = "hostel-loop";
let dbPromise: Promise<IDBPDatabase> | null = null;
let userId = "";
let cryptoKey: CryptoKey | null = null;
const listeners = new Set<() => void>();
let syncing = false;

function db(): Promise<IDBPDatabase> {
  dbPromise ??= openDB(DB_NAME, 1, {
    upgrade(d) {
      const outbox = d.createObjectStore("outbox", { keyPath: "operation_id" });
      outbox.createIndex("user", "user_id");
      const cache = d.createObjectStore("cache", { keyPath: "key" });
      cache.createIndex("user", "user_id");
    },
  });
  return dbPromise;
}

function b64urlToBytes(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

export async function initOffline(staffId: string, deviceKey: string): Promise<void> {
  userId = staffId;
  try {
    sessionStorage.setItem("hl_dk", JSON.stringify({ u: staffId, k: deviceKey }));
  } catch {
    // private mode: key stays in memory for this page only
  }
  cryptoKey = await crypto.subtle.importKey("raw", (await crypto.subtle.digest("SHA-256", b64urlToBytes(deviceKey))) as ArrayBuffer, "AES-GCM", false, ["encrypt", "decrypt"]);
  notify();
}

async function encrypt(value: Plain): Promise<{ iv: number[]; data: ArrayBuffer }> {
  if (!cryptoKey) throw new Error("Offline storage is locked. Sign in again.");
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const photo = value.photo ? Array.from(new Uint8Array(value.photo)) : undefined;
  const bytes = new TextEncoder().encode(JSON.stringify({ payload: value.payload, photo }));
  return { iv: Array.from(iv), data: await crypto.subtle.encrypt({ name: "AES-GCM", iv }, cryptoKey, bytes) };
}

async function decrypt(iv: number[], data: ArrayBuffer): Promise<Plain> {
  if (!cryptoKey) throw new Error("locked");
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: new Uint8Array(iv) }, cryptoKey, data);
  const parsed = JSON.parse(new TextDecoder().decode(plain)) as { payload: Record<string, unknown>; photo?: number[] };
  return { payload: parsed.payload, photo: parsed.photo ? new Uint8Array(parsed.photo).buffer : undefined };
}

function notify(): void {
  for (const l of listeners) l();
}

export function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export async function listOutbox(): Promise<OutboxItem[]> {
  if (!userId) return [];
  const all = (await (await db()).getAllFromIndex("outbox", "user", userId)) as OutboxItem[];
  return all.sort((a, b) => a.created_at.localeCompare(b.created_at));
}

export async function enqueue(input: { operationId: string; type: string; label: string; payload: Record<string, unknown>; photo?: Blob; status?: OutboxStatus }): Promise<void> {
  const enc = await encrypt({ payload: input.payload, photo: input.photo ? await input.photo.arrayBuffer() : undefined });
  const item: OutboxItem = {
    operation_id: input.operationId,
    user_id: userId,
    type: input.type,
    label: input.label,
    created_at: new Date().toISOString(),
    status: input.status ?? (navigator.onLine ? "pending" : "saved_locally"),
    attempts: 0,
    next_attempt_at: 0,
    last_error: "",
    result_summary: "",
    ...enc,
  };
  await (await db()).put("outbox", item);
  notify();
}

async function update(item: OutboxItem, patch: Partial<OutboxItem>): Promise<OutboxItem> {
  const next = { ...item, ...patch };
  await (await db()).put("outbox", next);
  notify();
  return next;
}

export async function discard(operationId: string): Promise<void> {
  await (await db()).delete("outbox", operationId);
  notify();
}

function summarise(outcome: OpOutcome): string {
  const r = outcome.result as Record<string, unknown>;
  if (r.parcel_id) return `Parcel ${r.parcel_id}`;
  if (Array.isArray(r.accepted)) {
    const pending = Array.isArray(r.pending) ? r.pending.length : 0;
    const conflicts = Array.isArray(r.conflicts) ? r.conflicts.length : 0;
    return `${r.accepted.length} saved${pending ? `, ${pending} need fixing` : ""}${conflicts ? `, ${conflicts} conflict(s) for supervisor` : ""}`;
  }
  return "Saved";
}

/** Sends queued operations in order. Idempotent: the same operation ID is reused on retry. */
export async function syncNow(force = false): Promise<void> {
  if (syncing || !userId || !cryptoKey || !navigator.onLine) return;
  syncing = true;
  try {
    for (const original of await listOutbox()) {
      let item = original;
      if (!["saved_locally", "pending", "failed"].includes(item.status)) continue;
      if (item.status === "failed" && !force) continue;
      if (!force && item.next_attempt_at > Date.now()) continue;
      item = await update(item, { status: "syncing" });
      try {
        const plain = await decrypt(item.iv, item.data);
        const payload = { ...plain.payload };
        if (item.type === "parcel.register" && plain.photo) {
          const form = new FormData();
          form.append("file", new Blob([plain.photo], { type: "image/jpeg" }), "parcel.jpg");
          form.append("client_key", item.operation_id);
          const up = await apiUpload<{ ref: string }>("/api/photos", form);
          payload.photo_ref = up.ref;
        }
        const outcome = await runOp(item.type, payload, { operationId: item.operation_id, origin: "offline", clientCreatedAt: item.created_at });
        const hasPending = Array.isArray((outcome.result as { pending?: unknown[] }).pending) && ((outcome.result as { pending: unknown[] }).pending.length > 0);
        await update(item, { status: outcome.status === "conflict" ? "conflict" : hasPending ? "failed" : "confirmed", result_summary: summarise(outcome), last_error: hasPending ? "Some entries were not accepted. Open the Laundry screen to fix them." : "", data: new ArrayBuffer(0), iv: [] });
      } catch (error) {
        const e = error as ApiError;
        if (e instanceof ApiError && !e.retryable && !e.isNetwork) {
          await update(item, { status: "failed", last_error: e.message, attempts: item.attempts + 1 });
        } else {
          const attempts = item.attempts + 1;
          await update(item, { status: "pending", attempts, last_error: e.message ?? "Will retry", next_attempt_at: Date.now() + Math.min(5 * 60_000, 2000 * 2 ** attempts + Math.random() * 1000) });
          if (e instanceof ApiError && e.isNetwork) break;
        }
      }
    }
    // Keep confirmed items visible for 12 hours, then drop them.
    for (const item of await listOutbox()) {
      if (item.status === "confirmed" && Date.now() - Date.parse(item.created_at) > 12 * 3600_000) await discard(item.operation_id);
    }
  } finally {
    syncing = false;
    notify();
  }
}

export async function outboxCounts(): Promise<Record<OutboxStatus, number>> {
  const counts: Record<OutboxStatus, number> = { saved_locally: 0, pending: 0, syncing: 0, confirmed: 0, conflict: 0, failed: 0 };
  for (const i of await listOutbox()) counts[i.status] += 1;
  return counts;
}

/** GET with an encrypted per-user fallback cache for previously loaded work. */
export async function cachedGet<T>(path: string, opts: { background?: boolean } = {}): Promise<{ data: T; stale: boolean; at: string }> {
  try {
    const data = await apiGet<T>(path, opts);
    if (userId && cryptoKey) {
      const enc = await encrypt({ payload: { v: data as unknown as Record<string, unknown> } });
      await (await db()).put("cache", { key: `${userId}:${path}`, user_id: userId, at: new Date().toISOString(), ...enc });
    }
    return { data, stale: false, at: new Date().toISOString() };
  } catch (error) {
    if (error instanceof ApiError && error.isNetwork && userId && cryptoKey) {
      const hit = (await (await db()).get("cache", `${userId}:${path}`)) as { iv: number[]; data: ArrayBuffer; at: string } | undefined;
      if (hit) {
        const plain = await decrypt(hit.iv, hit.data);
        return { data: plain.payload.v as T, stale: true, at: hit.at };
      }
    }
    throw error;
  }
}

/** Unsubmitted work (e.g. a room batch in progress), encrypted per user. */
export async function saveDraft(name: string, value: unknown): Promise<void> {
  if (!userId || !cryptoKey) return;
  const enc = await encrypt({ payload: { v: value as Record<string, unknown> } });
  await (await db()).put("cache", { key: `${userId}:draft:${name}`, user_id: userId, at: new Date().toISOString(), ...enc });
}

export async function loadDraft<T>(name: string): Promise<T | null> {
  if (!userId || !cryptoKey) return null;
  const hit = (await (await db()).get("cache", `${userId}:draft:${name}`)) as { iv: number[]; data: ArrayBuffer } | undefined;
  if (!hit) return null;
  try {
    return (await decrypt(hit.iv, hit.data)).payload.v as T;
  } catch {
    return null;
  }
}

export async function clearDraft(name: string): Promise<void> {
  if (!userId) return;
  await (await db()).delete("cache", `${userId}:draft:${name}`);
}

/**
 * Shared-device sign-out: wipe this user's cached data and confirmed outbox items, forget
 * the key and clear page caches. Unsynced operations stay encrypted and invisible to others;
 * they sync the next time the same staff member signs in on this device.
 */
export async function lockAndWipe(): Promise<void> {
  try {
    const d = await db();
    if (userId) {
      const tx = d.transaction(["cache", "outbox"], "readwrite");
      for (const key of await tx.objectStore("cache").index("user").getAllKeys(userId)) {
        // Unsubmitted drafts stay (encrypted, invisible to others) so a sign-out mid-room loses no work.
        if (!String(key).includes(":draft:")) await tx.objectStore("cache").delete(key);
      }
      for (const item of (await tx.objectStore("outbox").index("user").getAll(userId)) as OutboxItem[]) {
        if (item.status === "confirmed") await tx.objectStore("outbox").delete(item.operation_id);
      }
      await tx.done;
    }
  } catch {
    // storage unavailable: nothing to wipe
  }
  try {
    sessionStorage.removeItem("hl_dk");
  } catch {
    // ignore
  }
  try {
    if ("caches" in window) for (const k of await caches.keys()) if (k.startsWith("hl-pages")) await caches.delete(k);
    navigator.serviceWorker?.controller?.postMessage({ type: "WIPE_PAGES" });
  } catch {
    // ignore
  }
  userId = "";
  cryptoKey = null;
  notify();
}
