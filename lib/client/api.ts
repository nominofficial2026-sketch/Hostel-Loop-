"use client";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryable: boolean;
  readonly details?: Record<string, unknown>;
  constructor(status: number, code: string, message: string, retryable: boolean, details?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryable = retryable;
    this.details = details;
  }
  /** True when the request never reached the server (offline / DNS / connection reset). */
  get isNetwork(): boolean {
    return this.status === 0;
  }
}

export function newOperationId(): string {
  return `op_${crypto.randomUUID().replace(/-/g, "")}`;
}

async function parse<T>(res: Response): Promise<T> {
  let body: { ok?: boolean; data?: T; code?: string; message?: string; retryable?: boolean; details?: Record<string, unknown> } = {};
  try {
    body = await res.json();
  } catch {
    // non-JSON (proxy error page)
  }
  // Only an ended session signs the device out — a wrong PIN on the lock screen must not.
  if (res.status === 401 && body.code === "NOT_SIGNED_IN") window.dispatchEvent(new CustomEvent("hl:unauthorized"));
  if (res.status === 423 && body.code === "SESSION_LOCKED") window.dispatchEvent(new CustomEvent("hl:locked"));
  if (!res.ok || body.ok === false) {
    throw new ApiError(res.status, body.code ?? "HTTP_ERROR", body.message ?? "The server could not complete this request.", body.retryable ?? res.status >= 500, body.details);
  }
  return body.data as T;
}

export async function apiGet<T>(path: string, opts: { background?: boolean; signal?: AbortSignal } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, { headers: { accept: "application/json", ...(opts.background ? { "x-hl-background": "1" } : {}) }, cache: "no-store", credentials: "same-origin", signal: opts.signal });
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    throw new ApiError(0, "NETWORK", "No connection to the server.", true);
  }
  return parse<T>(res);
}

export async function apiPost<T>(path: string, body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify(body), credentials: "same-origin" });
  } catch {
    throw new ApiError(0, "NETWORK", "No connection to the server.", true);
  }
  return parse<T>(res);
}

export async function apiUpload<T>(path: string, form: FormData): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, { method: "POST", body: form, credentials: "same-origin" });
  } catch {
    throw new ApiError(0, "NETWORK", "No connection to the server.", true);
  }
  return parse<T>(res);
}

export interface OpOutcome<R = Record<string, unknown>> {
  status: "applied" | "replayed" | "conflict";
  operation_id: string;
  result: R;
}

export function runOp<R = Record<string, unknown>>(type: string, payload: unknown, opts: { operationId?: string; origin?: "online" | "offline"; branchId?: string; clientCreatedAt?: string } = {}): Promise<OpOutcome<R>> {
  return apiPost<OpOutcome<R>>("/api/ops", {
    operation_id: opts.operationId ?? newOperationId(),
    type,
    payload,
    origin: opts.origin ?? "online",
    client_created_at: opts.clientCreatedAt ?? new Date().toISOString(),
    ...(opts.branchId ? { branch_id: opts.branchId } : {}),
  });
}
