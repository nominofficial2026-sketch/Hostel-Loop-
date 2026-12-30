/** Application error with an HTTP status, a stable machine code and a worker-safe message. */
export class AppError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;
  readonly retryable: boolean;

  constructor(status: number, code: string, message: string, options: { details?: Record<string, unknown>; retryable?: boolean } = {}) {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.code = code;
    this.details = options.details;
    this.retryable = options.retryable ?? status >= 500;
  }
}

/** Checked by shape, not `instanceof`: after a hot reload the class can exist twice and its message would be hidden. */
function isAppError(e: unknown): e is AppError {
  return e instanceof AppError || (e instanceof Error && e.name === "AppError" && "code" in e && "status" in e);
}

/** Converts anything into a response body that never leaks stack traces or secrets. */
export function toErrorBody(error: unknown): { status: number; body: { ok: false; code: string; message: string; retryable: boolean; details?: Record<string, unknown> } } {
  if (isAppError(error)) {
    return { status: error.status, body: { ok: false, code: error.code, message: error.message, retryable: error.retryable, details: error.details } };
  }
  if (process.env.NODE_ENV !== "test") console.error("[hostel-loop] unexpected error", error instanceof Error ? error.message : error);
  return { status: 500, body: { ok: false, code: "INTERNAL_ERROR", message: "Something went wrong on the server. Nothing was confirmed. Try again shortly.", retryable: true } };
}
