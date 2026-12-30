import "server-only";
import { newId } from "./ids";
import { num, str } from "./ops/types";
import { branchSettings } from "./auth/actor";
import type { Runtime } from "./runtime";

/**
 * Background housekeeping, run only by the instance that holds the writer lease:
 *  - lost-clothes reports expire after `lost_clothes_days` (confirmed 30): status → expired
 *    (hidden from lists; the row and the audit history remain in Google Sheets),
 *  - parcel photos are deleted `photo_retention_days` (confirmed 90) after collection unless a
 *    supervisor placed a dispute hold. The parcel row keeps the purge date; custody history stays.
 * Every change is written through the branch writer and audited as actor "system".
 */
export async function runHousekeeping(runtime: Runtime, now = Date.now()): Promise<{ expired: number; purged: number }> {
  if (!runtime.lease.isValid()) return { expired: 0, purged: 0 };
  let expired = 0;
  let purged = 0;
  const branches = runtime.central.all("Branches").filter((b) => b.status === "active" && str(b.workbook_id));
  for (const b of branches) {
    const handle = await runtime.branch(str(b.branch_id)).catch(() => null);
    if (!handle) continue;
    const settings = branchSettings(runtime, handle.branchId);
    const iso = new Date(now).toISOString();
    const audit = (action: string, recordType: string, recordId: string, detail: string) => ({ event_id: newId("aud"), occurred_at: iso, actor_id: "system", actor_role: "system", action, record_type: recordType, record_id: recordId, detail, origin: "online" });

    const toExpire = handle.store.all("LostClothesReports").filter((r) => r.status === "open" && Date.parse(str(r.expires_at)) <= now);
    if (toExpire.length) {
      await handle.writer.submit((tx) => {
        for (const r of toExpire) {
          tx.update("LostClothesReports", str(r.report_id), { status: "expired", updated_at: iso });
          tx.insert("AuditEvents", audit("laundry.lost.expired", "LostClothesReport", str(r.report_id), `Not found within ${settings.lost_clothes_days} days`));
          for (const n of tx.filter("Notifications", (x) => x.dedupe_key === `lost:${r.report_id}` && x.status === "open")) tx.update("Notifications", str(n.notification_id), { status: "resolved", resolved_at: iso });
        }
      });
      expired += toExpire.length;
    }

    const days = num(settings.photo_retention_days) || 90;
    const due = handle.store
      .all("Parcels")
      .filter((p) => p.status === "collected" && str(p.photo_ref) && !str(p.photo_purged_at) && str(p.photo_hold) !== "true" && Date.parse(str(p.collected_at)) + days * 86400000 <= now)
      .slice(0, 50);
    for (const p of due) {
      // Drive refused or could not be reached: keep the address, so the next round tries again.
      if (!(await runtime.photos.remove(str(p.photo_ref)))) continue;
      await handle.writer.submit((tx) => {
        const cur = tx.get("Parcels", str(p.parcel_id));
        if (!cur || str(cur.photo_hold) === "true" || str(cur.photo_purged_at)) return; // hold placed meanwhile
        tx.update("Parcels", str(p.parcel_id), { photo_ref: "", photo_purged_at: iso, updated_at: iso });
        tx.insert("AuditEvents", audit("parcel.photo.purged", "Parcel", str(p.parcel_id), `Photo deleted ${days} days after collection (retention policy)`));
      });
      purged += 1;
    }
  }
  return { expired, purged };
}

const EVERY = 60 * 60 * 1000;
let lastRun = 0;
let running = false;

/**
 * Called on every signed-in request. Google's free hosting gives the server no processor time
 * between requests, so the hourly timer alone may never fire there; being used is what keeps it tidy.
 */
export function housekeepIfDue(runtime: Runtime, now = Date.now()): void {
  if (running || now - lastRun < EVERY || !runtime.lease.isValid()) return;
  running = true;
  lastRun = now;
  void runHousekeeping(runtime)
    .catch(() => undefined)
    .finally(() => {
      running = false;
    });
}

export function startHousekeeping(runtime: Runtime): void {
  const g = globalThis as unknown as { __hlHousekeeping?: NodeJS.Timeout };
  if (g.__hlHousekeeping) clearInterval(g.__hlHousekeeping);
  g.__hlHousekeeping = setInterval(() => housekeepIfDue(runtime), EVERY);
  g.__hlHousekeeping.unref?.();
}
