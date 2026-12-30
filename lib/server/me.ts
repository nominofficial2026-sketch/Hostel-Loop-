import "server-only";
import { createHmac } from "node:crypto";
import { parseLook } from "@/lib/shared/look";
import { NAV, ROLE_LABEL } from "@/lib/shared/permissions";
import { branchSettings, type Actor } from "./auth/actor";
import { num } from "./ops/types";
import type { Runtime } from "./runtime";

export type Me = ReturnType<typeof buildMe>;

/** Everything the browser needs about the signed-in staff member (no secrets except the device key). */
export function buildMe(runtime: Runtime, actor: Actor) {
  const staff = runtime.central.get("Staff", actor.staffId);
  // Per-user key that encrypts this user's offline data on the device; rotates when sessions are revoked.
  const deviceKey = createHmac("sha256", runtime.config.sessionSecret).update(`device-key:${actor.staffId}:${num(staff?.auth_version)}`).digest("base64url");
  const settings = branchSettings(runtime, actor.branchId);
  return {
    staffId: actor.staffId,
    loginId: actor.loginId,
    name: actor.name,
    role: actor.role,
    roleLabel: ROLE_LABEL[actor.role],
    branch: { id: actor.branchId, code: actor.branchCode, name: actor.branchName, timeZone: actor.timeZone },
    branches: actor.allBranches ? runtime.central.all("Branches").map((b) => ({ branch_id: String(b.branch_id), code: String(b.branch_code), name: String(b.branch_name), status: String(b.status) })) : [],
    language: actor.language,
    look: parseLook(staff?.appearance),
    mustChangePassword: actor.mustChangePassword,
    permissions: [...actor.permissions],
    nav: NAV.filter((n) => n.any.some((p) => actor.permissions.has(p))).map((n) => ({ key: n.key, href: n.href, icon: n.icon, group: n.group })),
    settings: {
      gate_locations: settings.gate_locations,
      correction_window_minutes: num(settings.correction_window_minutes) || 15,
      parcel_collection_start: settings.parcel_collection_start,
      parcel_collection_end: settings.parcel_collection_end,
      parcel_transfer_cutoff: settings.parcel_transfer_cutoff,
    },
    deviceKey,
    storage: runtime.config.storage,
    writerOk: runtime.lease.isValid(),
    inactivityMinutes: 20,
    trustedDevice: actor.deviceId !== "",
  };
}
