import { AppError } from "../errors";
import { SheetsApiError } from "./api";

/**
 * Every Google Sheets call made by the server passes through ONE executor:
 *  - a token-bucket quota governor kept below Google's per-user limit (60/min reads and
 *    writes; a batch counts once), so this process never throttles itself into 429s,
 *  - exponential backoff with jitter for retryable reads and for 429 on writes,
 *  - no blind retry of a write whose outcome is unknown (timeout/5xx/network): the caller
 *    reconciles by reading operation receipts instead (see writer.ts),
 *  - a circuit breaker that pauses calls after repeated transient failures,
 *  - metrics for the admin health page and the load-test report.
 */

interface SheetsMetrics {
  reads: number;
  writes: number;
  readRetries: number;
  writeRetries: number;
  quota429: number;
  failures: number;
  uncertainWrites: number;
  localThrottleWaitMs: number;
  lastErrorAt: string | null;
  lastError: string | null;
  latencies: number[]; // rolling window of last 500 call latencies (ms)
}

class TokenBucket {
  private tokens: number;
  private last = Date.now();
  constructor(private readonly perMinute: number, private readonly capacity: number) {
    this.tokens = capacity;
  }
  private refill(): void {
    const now = Date.now();
    this.tokens = Math.min(this.capacity, this.tokens + ((now - this.last) * this.perMinute) / 60_000);
    this.last = now;
  }
  /** Milliseconds until a token is available (0 = take now). */
  waitTime(): number {
    this.refill();
    if (this.tokens >= 1) return 0;
    return Math.ceil(((1 - this.tokens) * 60_000) / this.perMinute);
  }
  take(): void {
    this.refill();
    this.tokens -= 1;
  }
  available(): number {
    this.refill();
    return Math.floor(this.tokens);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class SheetsExecutor {
  private readonly readBucket: TokenBucket;
  private readonly writeBucket: TokenBucket;
  private consecutiveFailures = 0;
  private circuitOpenUntil = 0;
  readonly metrics: SheetsMetrics = { reads: 0, writes: 0, readRetries: 0, writeRetries: 0, quota429: 0, failures: 0, uncertainWrites: 0, localThrottleWaitMs: 0, lastErrorAt: null, lastError: null, latencies: [] };

  constructor(private readonly options: { readPerMinute: number; writePerMinute: number; maxWaitMs?: number; maxAttempts?: number; baseDelayMs?: number }) {
    // Small burst capacity so a cold start can load several workbooks quickly.
    this.readBucket = new TokenBucket(options.readPerMinute, Math.max(5, Math.floor(options.readPerMinute / 4)));
    this.writeBucket = new TokenBucket(options.writePerMinute, Math.max(3, Math.floor(options.writePerMinute / 6)));
  }

  /** Tokens currently available; used by the writer to decide how eagerly to commit. */
  budget(): { read: number; write: number } {
    return { read: this.readBucket.available(), write: this.writeBucket.available() };
  }

  writeWaitMs(): number {
    return this.writeBucket.waitTime();
  }

  private async takeToken(kind: "read" | "write", priority = false): Promise<void> {
    const bucket = kind === "read" ? this.readBucket : this.writeBucket;
    if (priority) {
      // Lease renewals must never queue behind a backlog of commits, or the lease would lapse.
      // They borrow a token immediately (the bucket may go briefly negative); the governor's
      // headroom below Google's 60/min keeps this inside the real quota.
      bucket.take();
      return;
    }
    const started = Date.now();
    const maxWait = this.options.maxWaitMs ?? 45_000;
    for (;;) {
      const wait = bucket.waitTime();
      if (wait === 0) {
        bucket.take();
        this.metrics.localThrottleWaitMs += Date.now() - started;
        return;
      }
      if (Date.now() - started + wait > maxWait) {
        throw new AppError(503, "SHEETS_BUSY", "The server is at its Google Sheets request budget. Nothing was sent. It will retry automatically.", { retryable: true });
      }
      await sleep(Math.min(wait, 1000));
    }
  }

  private checkCircuit(): void {
    if (this.circuitOpenUntil > Date.now()) {
      throw new AppError(503, "SHEETS_PAUSED", "Google Sheets is failing repeatedly, so requests are paused for a few seconds. Nothing was sent.", { retryable: true });
    }
  }

  private delay(attempt: number, retryAfterMs?: number): number {
    const base = this.options.baseDelayMs ?? 500;
    const exp = Math.min(32_000, base * 2 ** (attempt - 1));
    return Math.max(retryAfterMs ?? 0, exp) + Math.floor(Math.random() * 1000);
  }

  private recordLatency(ms: number): void {
    this.metrics.latencies.push(ms);
    if (this.metrics.latencies.length > 500) this.metrics.latencies.shift();
  }

  private noteFailure(error: unknown, transient: boolean): void {
    this.metrics.failures += 1;
    this.metrics.lastErrorAt = new Date().toISOString();
    this.metrics.lastError = error instanceof Error ? error.message.slice(0, 200) : String(error);
    if (transient) {
      this.consecutiveFailures += 1;
      if (this.consecutiveFailures >= 5) this.circuitOpenUntil = Date.now() + 20_000;
    }
  }

  async read<T>(fn: () => Promise<T>, opts: { priority?: boolean } = {}): Promise<T> {
    this.checkCircuit();
    const attempts = this.options.maxAttempts ?? 5;
    for (let attempt = 1; ; attempt += 1) {
      await this.takeToken("read", opts.priority);
      const started = Date.now();
      try {
        const result = await fn();
        this.metrics.reads += 1;
        this.recordLatency(Date.now() - started);
        this.consecutiveFailures = 0;
        return result;
      } catch (error) {
        const retryable = error instanceof SheetsApiError && error.retryable;
        if (error instanceof SheetsApiError && error.status === 429) this.metrics.quota429 += 1;
        this.noteFailure(error, retryable);
        if (!retryable || attempt >= attempts) throw mapError(error, "read");
        this.metrics.readRetries += 1;
        await sleep(this.delay(attempt, error instanceof SheetsApiError ? error.retryAfterMs : undefined));
      }
    }
  }

  /**
   * Writes are retried ONLY on HTTP 429 (Google rejects those before applying anything).
   * Any other failure is surfaced; an ambiguous one as SHEETS_OUTCOME_UNCERTAIN.
   */
  async write<T>(fn: () => Promise<T>, opts: { priority?: boolean } = {}): Promise<T> {
    this.checkCircuit();
    const attempts = this.options.maxAttempts ?? 5;
    for (let attempt = 1; ; attempt += 1) {
      await this.takeToken("write", opts.priority);
      const started = Date.now();
      try {
        const result = await fn();
        this.metrics.writes += 1;
        this.recordLatency(Date.now() - started);
        this.consecutiveFailures = 0;
        return result;
      } catch (error) {
        if (error instanceof SheetsApiError && error.status === 429) {
          this.metrics.quota429 += 1;
          this.noteFailure(error, false);
          if (attempt < attempts) {
            this.metrics.writeRetries += 1;
            await sleep(this.delay(attempt, error.retryAfterMs));
            continue;
          }
          throw new AppError(503, "SHEETS_QUOTA", "Google Sheets is rate-limiting requests. Nothing was saved. It will retry automatically.", { retryable: true });
        }
        const transient = error instanceof SheetsApiError && error.retryable;
        this.noteFailure(error, transient);
        if (transient) this.metrics.uncertainWrites += 1;
        throw mapError(error, "write");
      }
    }
  }

  circuit(): { open: boolean; consecutiveFailures: number } {
    return { open: this.circuitOpenUntil > Date.now(), consecutiveFailures: this.consecutiveFailures };
  }
}

function mapError(error: unknown, kind: "read" | "write"): AppError {
  if (error instanceof AppError) return error;
  if (error instanceof SheetsApiError) {
    if (error.status === 401 || error.status === 403) return new AppError(503, "SHEETS_PERMISSION", "The server's Google account cannot access a configured workbook. Check sharing.", { retryable: false });
    if (error.status === 404) return new AppError(503, "SHEETS_NOT_FOUND", "A configured Google Sheets workbook was not found.", { retryable: false });
    if (error.status === 400) return new AppError(500, "SHEETS_BAD_REQUEST", "Google Sheets rejected the request. Nothing was saved.", { retryable: false });
    if (kind === "write" && error.retryable) {
      return new AppError(503, "SHEETS_OUTCOME_UNCERTAIN", "Google Sheets did not confirm the save. The server is checking whether it was applied.", { retryable: true });
    }
  }
  return new AppError(503, "SHEETS_UNAVAILABLE", "Google Sheets could not be reached. Try again shortly.", { retryable: true });
}

export function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}
