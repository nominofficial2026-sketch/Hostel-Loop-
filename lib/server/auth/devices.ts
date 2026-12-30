import "server-only";
import { newId } from "../ids";
import { str } from "../ops/types";
import type { Rec, Tx } from "../db/store";
import type { Runtime } from "../runtime";

/**
 * Trusted devices. Ticking "Trust this device" keeps someone signed in for months, so the server
 * must be able to end it: every trusted sign-in has a row here, checked on every request.
 * It ends when they sign out, change their PIN, have it reset, or remove the device themselves.
 */

/** "Chrome on Android": enough for a person to recognise their own phone. */
export function deviceLabel(userAgent: string): string {
  const has = (...words: string[]) => words.some((w) => userAgent.includes(w));
  const system = has("Android") ? "Android" : has("iPhone") ? "iPhone" : has("iPad") ? "iPad" : has("Windows") ? "Windows" : has("Macintosh") ? "Mac" : has("Linux") ? "Linux" : "";
  const browser = has("Edg/", "EdgA/") ? "Edge" : has("SamsungBrowser") ? "Samsung Internet" : has("Firefox/", "FxiOS") ? "Firefox" : has("Chrome/", "CriOS") ? "Chrome" : has("Safari/") ? "Safari" : "Browser";
  return system ? `${browser} on ${system}` : browser;
}

export async function trustDevice(runtime: Runtime, staffId: string, userAgent: string): Promise<string> {
  const deviceId = newId("dev");
  const now = new Date().toISOString();
  await runtime.centralWriter.submit((tx) => tx.insert("TrustedDevices", { device_id: deviceId, staff_id: staffId, label: deviceLabel(userAgent), status: "active", created_at: now, last_seen_at: now }));
  return deviceId;
}

export function isTrusted(runtime: Runtime, deviceId: string, staffId: string): boolean {
  const row = runtime.central.get("TrustedDevices", deviceId);
  return !!row && row.status === "active" && row.staff_id === staffId;
}

/** Remembers the day a device was last used. At most one write per device per day (Sheets quota). */
export async function noteDeviceUse(runtime: Runtime, deviceId: string): Promise<void> {
  const seen = Date.parse(str(runtime.central.get("TrustedDevices", deviceId)?.last_seen_at));
  if (Date.now() - seen < 24 * 60 * 60 * 1000) return;
  await runtime.centralWriter.submit((tx) => tx.update("TrustedDevices", deviceId, { last_seen_at: new Date().toISOString() })).catch(() => undefined);
}

export function endDevice(tx: Tx, deviceId: string, by: string, at: string): void {
  tx.update("TrustedDevices", deviceId, { status: "ended", ended_at: at, ended_by: by });
}

/** Ends every trusted sign-in of one person, except (optionally) the device in their hand. */
export function endAllDevices(tx: Tx, staffId: string, by: string, at: string, keep = ""): void {
  for (const d of tx.filter("TrustedDevices", (r: Rec) => r.staff_id === staffId && r.status === "active" && r.device_id !== keep)) endDevice(tx, str(d.device_id), by, at);
}
