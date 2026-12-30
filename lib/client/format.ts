const tz = () => (typeof window !== "undefined" ? (window as unknown as { __HL_TZ?: string }).__HL_TZ : undefined) ?? "Asia/Kolkata";

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", { timeZone: tz(), day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: true }).format(d);
}

export function formatTime(value: string | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", { timeZone: tz(), hour: "2-digit", minute: "2-digit", hour12: true }).format(d);
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value.length === 10 ? `${value}T12:00:00Z` : value);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", { timeZone: tz(), day: "2-digit", month: "short", year: "numeric" }).format(d);
}

export function relative(value: string): string {
  const diff = Date.now() - Date.parse(value);
  if (!Number.isFinite(diff)) return "";
  const lang = typeof document === "undefined" ? "en" : document.documentElement.lang;
  if (lang === "kn" || lang === "hi") {
    const min = Math.max(0, Math.round(diff / 60000));
    const f = new Intl.RelativeTimeFormat(lang, { style: "short", numeric: min < 1 ? "auto" : "always" });
    if (min < 1) return f.format(0, "second");
    if (min < 60) return f.format(-min, "minute");
    return min < 1410 ? f.format(-Math.round(min / 60), "hour") : f.format(-Math.round(min / 1440), "day");
  }
  const m = Math.round(diff / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return `${Math.round(h / 24)} d ago`;
}

export function actionLabel(action: string): string {
  const map: Record<string, string> = {
    "laundry.intake.room_confirmed": "Laundry taken in — room saved",
    "laundry.return.room_confirmed": "Laundry given back — room saved",
    "laundry.intake.corrected": "Laundry entry corrected",
    "laundry.cycle.opened": "Laundry round started",
    "laundry.cycle.closed": "Laundry round finished",
    "laundry.return.mismatch_reported": "Laundry count reported",
    "laundry.lost.reported": "Lost clothes reported",
    "laundry.lost.found": "Lost clothes found",
    "parcel.photo.added": "Parcel photo added",
    "parcel.recipient_assigned": "Parcel owner found",
    "parcel.registered": "Parcel registered at gate",
    "parcel.recipient_corrected": "Parcel recipient corrected",
    "parcel.batch.created": "Parcels given to warden",
    "parcel.batch.carried": "Warden took parcels from gate",
    "parcel.batch.accepted": "Parcels received in parcel room",
    "parcel.batch.count_mismatch": "Parcel count did not match",
    "parcel.batch.cancelled": "Sending cancelled",
    "parcel.collected": "Parcels handed to student",
    "parcel.released": "Parcel released for collection",
    "parcel.handover.created": "Parcels handed to staff",
    "parcel.handover.accepted": "Staff accepted parcels",
    "parcel.handover.declined": "Staff declined parcels",
    "parcel.handover.returned": "Parcels returned to room",
    "student.created": "Student added",
    "student.updated": "Student updated",
    "settings.updated": "Branch settings changed",
    "floor.created": "Floor added",
    "floor.updated": "Floor updated",
    "conflict.resolved": "Double-checked entry fixed",
    "exception.noted": "Note added",
    "archive.exported": "Archive exported and verified",
  };
  return map[action] ?? action.replace(/[._]/g, " ");
}

/** "18:00" → "6:00 pm" (12-hour everywhere staff read a time). Empty → "Not set". */
export function clock12(hhmm: string | null | undefined): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm ?? "").trim());
  if (!m) return "Not set";
  const h = Number(m[1]);
  return `${h % 12 === 0 ? 12 : h % 12}:${m[2]} ${h < 12 ? "am" : "pm"}`;
}
