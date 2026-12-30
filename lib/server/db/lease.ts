import { randomBytes } from "node:crypto";
import { tabRange, type RawCell, type SheetsApi } from "../sheets/api";
import type { SheetsExecutor } from "../sheets/executor";
import { META_KEYS, SYSTEM_META } from "../sheets/schema";

/**
 * Distributed writer lease stored in the central workbook's SystemMeta.
 *
 * Google Sheets has no compare-and-swap, so an in-memory mutex cannot coordinate separate
 * server instances. This lease makes exactly one server process the writer:
 *   1. read the lease rows; if another owner holds an unexpired lease, stay read-only;
 *   2. write {owner, token+1, expiry}; wait; read back — only the owner that survived proceeds;
 *   3. renew in the background; every renewal re-verifies ownership first (fencing);
 *   4. the writer refuses to commit unless the lease is locally valid with a safety margin,
 *      so a process that lost connectivity stops writing before another can take over.
 * Assumes server clocks are NTP-synchronised to within the safety margin (documented).
 */

const LEASE_RANGE = tabRange(SYSTEM_META, `A2:B${META_KEYS.length + 1}`);

interface LeaseStatus {
  leader: boolean;
  owner: string;
  token: number;
  validUntil: number;
  heldBy: string;
  lastRenewAt: number;
  lastError: string | null;
}

export class WriterLease {
  readonly owner: string;
  private token = 0;
  private validUntil = 0;
  private heldBy = "";
  private lastRenewAt = 0;
  private lastError: string | null = null;
  private timer: NodeJS.Timeout | null = null;
  private released = false;
  private reclaiming: Promise<boolean> | null = null;

  constructor(
    private readonly api: SheetsApi,
    private readonly exec: SheetsExecutor,
    private readonly workbookId: string,
    instanceId: string,
    private readonly ttlMs = 60_000,
    private readonly renewMs = 20_000,
    private readonly marginMs = 8_000,
  ) {
    this.owner = `hl-${instanceId}-${randomBytes(4).toString("hex")}`;
  }

  private async read(): Promise<{ owner: string; token: number; expiresAt: number }> {
    const res = await this.exec.read(() => this.api.batchGetValues(this.workbookId, [LEASE_RANGE]), { priority: true });
    const kv = new Map((res[0]?.values ?? []).map((r) => [String(r[0] ?? ""), r[1]]));
    const exp = kv.get("lease_expires_at");
    return {
      owner: String(kv.get("lease_owner") ?? ""),
      token: Number(kv.get("lease_token") ?? 0) || 0,
      expiresAt: typeof exp === "string" ? Date.parse(exp) || 0 : 0,
    };
  }

  private async write(owner: string, token: number, expiresAt: number): Promise<void> {
    // Rows follow META_KEYS order (row 2 = schema_version ... ).
    const idx = (k: (typeof META_KEYS)[number]) => META_KEYS.indexOf(k) + 2;
    const values: Array<{ range: string; values: RawCell[][] }> = [
      { range: tabRange(SYSTEM_META, `B${idx("lease_owner")}:B${idx("lease_acquired_at")}`), values: [[owner], [token], [expiresAt ? new Date(expiresAt).toISOString() : ""], [new Date().toISOString()]] },
    ];
    await this.exec.write(() => this.api.batchUpdateValues(this.workbookId, values), { priority: true });
  }

  /** Tries to become the writer. Returns true on success. */
  async acquire(): Promise<boolean> {
    try {
      const current = await this.read();
      const now = Date.now();
      if (current.owner && current.owner !== this.owner && current.expiresAt > now) {
        this.heldBy = current.owner;
        this.validUntil = 0;
        return false;
      }
      const token = current.token + 1;
      const expiresAt = now + this.ttlMs;
      await this.write(this.owner, token, expiresAt);
      await new Promise((r) => setTimeout(r, this.api.kind === "google" ? 1500 : 5));
      const confirm = await this.read();
      if (confirm.owner !== this.owner || confirm.token !== token) {
        this.heldBy = confirm.owner;
        this.validUntil = 0;
        return false;
      }
      this.token = token;
      this.validUntil = expiresAt - this.marginMs;
      this.heldBy = this.owner;
      this.lastRenewAt = Date.now();
      this.lastError = null;
      return true;
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error);
      return false;
    }
  }

  private async renew(): Promise<void> {
    try {
      if (!this.isValid()) {
        await this.reclaim();
        return;
      }
      const current = await this.read();
      if (current.owner !== this.owner || current.token !== this.token) {
        // Fenced out: another process took over. Stop writing immediately.
        this.validUntil = 0;
        this.heldBy = current.owner;
        return;
      }
      const expiresAt = Date.now() + this.ttlMs;
      await this.write(this.owner, this.token, expiresAt);
      this.validUntil = expiresAt - this.marginMs;
      this.lastRenewAt = Date.now();
      this.lastError = null;
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error);
      // validUntil is left alone: it expires by itself if renewals keep failing.
    }
  }

  /**
   * Takes back a lease that lapsed while the server was paused (a free Cloud Run instance sleeps
   * between requests, so background renewal stops). Never takes it from another live owner, and
   * never after `release()`. Callers must re-read their workbook when `fence` has changed.
   */
  reclaim(): Promise<boolean> {
    if (this.released) return Promise.resolve(false);
    this.reclaiming ??= this.acquire().finally(() => {
      this.reclaiming = null;
    });
    return this.reclaiming;
  }

  /** Goes up every time the lease is taken: a new value means another server may have written in between. */
  get fence(): number {
    return this.token;
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.renew(), this.renewMs);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async release(): Promise<void> {
    this.released = true;
    this.stop();
    if (!this.isValid()) return;
    try {
      await this.write("", this.token, 0);
    } catch {
      // best effort; the lease expires on its own
    }
    this.validUntil = 0;
  }

  isValid(): boolean {
    return this.validUntil > Date.now();
  }

  status(): LeaseStatus {
    return { leader: this.isValid(), owner: this.owner, token: this.token, validUntil: this.validUntil, heldBy: this.heldBy, lastRenewAt: this.lastRenewAt, lastError: this.lastError };
  }
}
