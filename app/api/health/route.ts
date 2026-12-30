import { getRuntime } from "@/lib/server/runtime";
import { json } from "@/lib/server/http";

/** Public liveness probe. Reveals no configuration or data. */
export async function GET() {
  try {
    const runtime = await getRuntime();
    const ok = runtime.lease.isValid() && !runtime.exec.circuit().open;
    return json({ ok, writer: runtime.lease.isValid() }, ok ? 200 : 503);
  } catch {
    return json({ ok: false }, 503);
  }
}
