/**
 * Parcel custody states. The stored `status` records where the package physically is; the
 * display stage adds the collection-window rule on top, so "ready" is never stored and can
 * never be shown for a parcel that has not been physically accepted into the parcel room.
 */
type ParcelStatus = "at_gate" | "in_transit" | "in_room" | "handover_pending" | "with_staff" | "collected";

export type ParcelStage =
  | "at_gate" // Received at gate · awaiting transfer
  | "in_transit" // In a transfer batch awaiting counted acceptance
  | "awaiting_window" // In parcel room, waiting for its collection window
  | "needs_release" // In parcel room, branch schedule not configured: supervisor releases
  | "ready" // Ready for collection
  | "handover_pending" // Being handed to staff, awaiting acceptance
  | "with_staff" // Held by security/hostel staff
  | "collected"
  | "unidentified" // in the parcel room without a recipient: never collectable until assigned
  | "photo_needed"; // camera failed at the gate: not collectable until a photo is added

export function parcelStage(p: { status?: unknown; available_from?: unknown; recipient_member_id?: unknown; photo_ref?: unknown; photo_purged_at?: unknown }, now: number): ParcelStage {
  const status = String(p.status) as ParcelStatus;
  if (status === "in_room" && p.recipient_member_id !== undefined && !String(p.recipient_member_id)) return "unidentified";
  if (status === "in_room" && p.photo_ref !== undefined && !String(p.photo_ref) && !String(p.photo_purged_at ?? "")) return "photo_needed";
  if (status === "in_room") {
    const from = Date.parse(String(p.available_from ?? ""));
    if (!Number.isFinite(from)) return "needs_release";
    return now >= from ? "ready" : "awaiting_window";
  }
  if (status === "at_gate" || status === "in_transit" || status === "handover_pending" || status === "with_staff" || status === "collected") return status;
  return "at_gate";
}

export const STAGE_TONE: Record<ParcelStage, "neutral" | "info" | "warn" | "ok" | "muted"> = {
  at_gate: "warn",
  in_transit: "info",
  awaiting_window: "neutral",
  needs_release: "warn",
  ready: "ok",
  handover_pending: "info",
  with_staff: "neutral",
  collected: "muted",
  unidentified: "warn",
  photo_needed: "warn",
};
