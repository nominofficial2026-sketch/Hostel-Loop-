import { normaliseMemberId } from "@/lib/shared/validation";
import type { Rec, Tx } from "../db/store";
import { AppError } from "../errors";
import type { OpContext } from "../ops/types";
import { num, str } from "../ops/types";

type Reader = Pick<Tx, "find" | "filter"> | { find: (tab: string, p: (r: Rec) => boolean) => Rec | undefined; filter: (tab: string, p: (r: Rec) => boolean) => Rec[] };

export function activeStudent(r: Reader, memberId: string): Rec | undefined {
  return r.find("Students", (s) => s.member_id === memberId && s.status === "active");
}

export function requireMember(raw: unknown): string {
  const id = normaliseMemberId(raw);
  if (!id) throw new AppError(422, "INVALID_MEMBER_ID", "That Member ID is not valid. Check it and type it again.", { retryable: false });
  return id;
}

function correctionWindowMs(ctx: OpContext): number {
  const minutes = num(ctx.settings.correction_window_minutes) || 15;
  return minutes * 60 * 1000;
}

/**
 * Ordinary-entry correction gate: the author may correct inside the window. After the window
 * the worker is directed to the supervisor; the post-window approval procedure is not yet
 * authorised (decision register item 10), so only the unassigned `corrections.override`
 * permission bypasses it.
 */
export function assertCorrectable(ctx: OpContext, recordedAt: unknown, recordedBy: unknown): void {
  const override = ctx.actor.permissions.has("corrections.override");
  if (override) return;
  if (str(recordedBy) !== ctx.actor.staffId) {
    throw new AppError(403, "NOT_YOUR_ENTRY", "Only the person who made this entry can correct it. Ask your supervisor.", { retryable: false });
  }
  const age = ctx.now - Date.parse(str(recordedAt));
  if (!(age >= 0 && age <= correctionWindowMs(ctx))) {
    throw new AppError(409, "CORRECTION_WINDOW_CLOSED", "The correction time has passed. Please contact your supervisor.", { retryable: false, details: { windowMinutes: correctionWindowMs(ctx) / 60000 } });
  }
}

export function listOf(value: unknown): string[] {
  return str(value)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}
