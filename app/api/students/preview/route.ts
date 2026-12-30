import { z } from "zod";
import { AppError } from "@/lib/server/errors";
import { readJson, route } from "@/lib/server/http";
import { requirePermission, resolveBranch } from "@/lib/server/auth/actor";
import { planImport } from "@/lib/server/domain/students";

const body = z.object({
  branch_id: z.string().optional(),
  rows: z.array(z.object({ member_id: z.string().max(40), display_name: z.string().max(200), room: z.string().max(40).optional(), floor: z.string().max(60).optional(), status: z.string().max(20).optional() })).min(1).max(5000),
});

/** Import preview: shows every create/update (with original values) and every rejected row. Writes nothing. */
export const POST = route(async ({ req, actor, runtime }) => {
  requirePermission(actor, "students.import");
  const parsed = body.safeParse(await readJson(req, 4_000_000));
  if (!parsed.success) throw new AppError(422, "VALIDATION_ERROR", "The file must have columns member_id and display_name, with at most 5000 rows.", { retryable: false });
  const { store } = await runtime.branch(resolveBranch(actor, parsed.data.branch_id));
  return planImport(store, parsed.data.rows);
});
