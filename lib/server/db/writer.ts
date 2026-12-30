import { AppError } from "../errors";
import type { WriterLease } from "./lease";
import { Tx, type WorkbookStore } from "./store";

type JobFn<T> = (tx: Tx) => T;

interface Job {
  run: JobFn<unknown>;
  resolve: (value: unknown) => void;
  reject: (error: unknown) => void;
  enqueuedAt: number;
}

interface WriterMetrics {
  commits: number;
  jobsCommitted: number;
  jobsRejected: number;
  maxBatch: number;
  queueDepth: number;
  maxQueueDepth: number;
  uncertainResolvedApplied: number;
  uncertainResolvedNotApplied: number;
  refreshes: number;
  lastCommitAt: number;
  queueWaitMs: number[];
}

/**
 * The single controlled write path for one workbook.
 *
 * Every mutation is a job. Jobs are serialised: each runs against a transaction that already
 * contains the staged effects of the jobs before it, so business rules (duplicate Member ID
 * in a cycle, exact return counts, parcel status) are checked against an up-to-date view.
 * A job that throws is rolled back to its savepoint without affecting the others.
 *
 * Group commit: all jobs collected within one tick are written in ONE batchUpdate (one
 * quota unit, applied together by Google). When Google's response is lost, the writer
 * re-reads the workbook and checks whether the batch's first inserted row exists — it never
 * blindly re-sends a write that may already have been applied.
 */
export class StoreWriter {
  private queue: Job[] = [];
  private draining = false;
  private lastRefresh = Date.now();
  private seenFence: number;
  readonly metrics: WriterMetrics = { commits: 0, jobsCommitted: 0, jobsRejected: 0, maxBatch: 0, queueDepth: 0, maxQueueDepth: 0, uncertainResolvedApplied: 0, uncertainResolvedNotApplied: 0, refreshes: 0, lastCommitAt: 0, queueWaitMs: [] };

  constructor(
    readonly store: WorkbookStore,
    private readonly lease: WriterLease,
    private readonly options: { intervalMs: number; maxBatch?: number; refreshMs?: number },
  ) {
    this.seenFence = lease.fence;
  }

  submit<T>(run: JobFn<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.queue.push({ run, resolve: resolve as (v: unknown) => void, reject, enqueuedAt: Date.now() });
      this.metrics.queueDepth = this.queue.length;
      this.metrics.maxQueueDepth = Math.max(this.metrics.maxQueueDepth, this.queue.length);
      void this.drain();
    });
  }

  /** Runs a refresh (full re-read) exclusively, between commits. */
  refresh(): Promise<void> {
    return this.submit(() => "__refresh__" as const).then(() => undefined);
  }

  private async drain(): Promise<void> {
    if (this.draining) return;
    this.draining = true;
    try {
      while (this.queue.length > 0) {
        // Coalesce: wait a short tick so concurrent submissions share one commit.
        await new Promise((r) => setTimeout(r, this.options.intervalMs));
        try {
          await this.ensureFresh();
        } catch {
          continue; // queued jobs were rejected as retryable; nothing is written while stale
        }
        const batch = this.queue.splice(0, this.options.maxBatch ?? 150);
        this.metrics.queueDepth = this.queue.length;
        await this.process(batch);
      }
    } finally {
      this.draining = false;
    }
  }

  private async ensureFresh(): Promise<void> {
    if (!this.lease.isValid()) await this.lease.reclaim();
    const fence = this.lease.fence;
    if (fence !== this.seenFence) this.store.stale = true; // the lease lapsed in between: re-read before writing
    const due = this.options.refreshMs && Date.now() - this.lastRefresh > this.options.refreshMs;
    if (this.store.stale || due) {
      try {
        await this.store.reload();
        this.seenFence = fence;
        this.lastRefresh = Date.now();
        this.metrics.refreshes += 1;
      } catch (error) {
        if (this.store.stale) {
          // Cannot verify the current state: refuse writes rather than risk duplicates.
          const pending = this.queue.splice(0);
          for (const job of pending) job.reject(new AppError(503, "STORE_RECOVERING", "The server is re-checking Google Sheets after an interrupted save. Nothing new was saved. It will retry.", { retryable: true }));
          throw error;
        }
      }
    }
  }

  private async process(batch: Job[]): Promise<void> {
    const tx = new Tx(this.store);
    const outcomes: Array<{ job: Job; ok: boolean; value?: unknown; error?: unknown }> = [];
    for (const job of batch) {
      const sp = tx.savepoint();
      try {
        const value = job.run(tx);
        if (value === "__refresh__") {
          this.lastRefresh = 0;
        }
        outcomes.push({ job, ok: true, value });
      } catch (error) {
        tx.rollback(sp);
        outcomes.push({ job, ok: false, error });
      }
    }

    const succeeded = outcomes.filter((o) => o.ok);
    let commitError: unknown = null;
    if (!tx.isEmpty) {
      if (!this.lease.isValid()) {
        commitError = new AppError(503, "NOT_WRITER", "Hostel Loop is just starting up, so this was not saved. Try again in a minute.", { retryable: true });
      } else {
        const requests = this.store.buildCommit(tx);
        try {
          await this.store.exec.write(() => this.store.api.batchUpdate(this.store.workbookId, requests));
          this.store.applyCommitted(tx);
          this.metrics.commits += 1;
          this.metrics.lastCommitAt = Date.now();
          this.metrics.maxBatch = Math.max(this.metrics.maxBatch, succeeded.length);
        } catch (error) {
          commitError = await this.reconcile(tx, error);
        }
      }
    }

    for (const o of outcomes) {
      this.metrics.queueWaitMs.push(Date.now() - o.job.enqueuedAt);
      if (this.metrics.queueWaitMs.length > 1000) this.metrics.queueWaitMs.shift();
      if (o.ok && !commitError) {
        this.metrics.jobsCommitted += 1;
        o.job.resolve(o.value);
      } else {
        this.metrics.jobsRejected += 1;
        o.job.reject(o.ok ? commitError : o.error);
      }
    }
    if (this.lastRefresh === 0) {
      await this.store.reload().catch(() => undefined);
      this.lastRefresh = Date.now();
      this.metrics.refreshes += 1;
    }
  }

  /** Returns null when the batch is confirmed applied, otherwise the error to report. */
  private async reconcile(tx: Tx, error: unknown): Promise<unknown> {
    const uncertain = error instanceof AppError && error.code === "SHEETS_OUTCOME_UNCERTAIN";
    if (!uncertain) return error;
    const marker = tx.firstInserted();
    try {
      await this.store.reload();
      this.lastRefresh = Date.now();
      if (marker && this.store.get(marker.tab, marker.id)) {
        this.metrics.uncertainResolvedApplied += 1;
        this.metrics.commits += 1;
        return null; // Google applied it; the reload already contains the rows.
      }
      this.metrics.uncertainResolvedNotApplied += 1;
      return new AppError(503, "SAVE_NOT_APPLIED", "Google Sheets did not save this. Nothing was recorded. It will retry with the same operation ID.", { retryable: true });
    } catch {
      this.store.stale = true;
      return new AppError(503, "SAVE_UNCERTAIN", "The save could not be confirmed yet. Do not re-enter it: it will be checked and retried with the same operation ID.", { retryable: true });
    }
  }
}
