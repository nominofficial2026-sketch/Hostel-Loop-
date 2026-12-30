"use client";

import { ApiError, newOperationId, runOp, type OpOutcome } from "./api";
import { enqueue } from "./offline";

type SubmitResult<R> = { kind: "server"; outcome: OpOutcome<R> } | { kind: "queued"; operationId: string };

/**
 * Sends an operation now; if the device is offline (or the server could not confirm) and the
 * operation is allowed offline, it is stored encrypted in the device outbox with the SAME
 * operation ID, so the later sync is idempotent. Never reports a queued item as confirmed.
 */
export async function submitOperation<R = Record<string, unknown>>(type: string, payload: Record<string, unknown>, opts: { label: string; offline?: boolean; photo?: Blob; branchId?: string }): Promise<SubmitResult<R>> {
  const operationId = newOperationId();
  if (opts.offline && !navigator.onLine) {
    await enqueue({ operationId, type, label: opts.label, payload, photo: opts.photo, status: "saved_locally" });
    return { kind: "queued", operationId };
  }
  try {
    const outcome = await runOp<R>(type, payload, { operationId, branchId: opts.branchId });
    return { kind: "server", outcome };
  } catch (error) {
    if (opts.offline && error instanceof ApiError && (error.isNetwork || error.retryable)) {
      await enqueue({ operationId, type, label: opts.label, payload, photo: opts.photo, status: error.isNetwork ? "saved_locally" : "pending" });
      return { kind: "queued", operationId };
    }
    throw error;
  }
}
