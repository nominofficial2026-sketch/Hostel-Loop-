import { route } from "@/lib/server/http";
import { buildMe } from "@/lib/server/me";

export const GET = route(async ({ actor, runtime }) => buildMe(runtime, actor));
