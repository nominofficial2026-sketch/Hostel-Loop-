/**
 * Branch-local time helpers (isomorphic). Every branch stores its IANA timezone; all records are
 * stored as UTC ISO instants and converted only for display and for schedule rules.
 */

interface ZonedParts {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekday: number; // 0 = Sunday
}

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string): Intl.DateTimeFormat {
  let f = formatterCache.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      weekday: "short",
    });
    formatterCache.set(timeZone, f);
  }
  return f;
}

const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export function zonedParts(instant: Date | number, timeZone: string): ZonedParts {
  const parts = formatter(timeZone).formatToParts(typeof instant === "number" ? new Date(instant) : instant);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "0";
  return {
    year: Number(get("year")),
    month: Number(get("month")),
    day: Number(get("day")),
    hour: Number(get("hour")) % 24,
    minute: Number(get("minute")),
    second: Number(get("second")),
    weekday: WEEKDAYS[get("weekday")] ?? 0,
  };
}

/** Converts a wall-clock time in `timeZone` to a UTC epoch (ms). Handles DST-free and DST zones. */
export function zonedTimeToUtc(year: number, month: number, day: number, hour: number, minute: number, timeZone: string): number {
  let guess = Date.UTC(year, month - 1, day, hour, minute);
  for (let i = 0; i < 3; i += 1) {
    const p = zonedParts(guess, timeZone);
    const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
    const target = Date.UTC(year, month - 1, day, hour, minute);
    const diff = target - asUtc;
    if (diff === 0) break;
    guess += diff;
  }
  return guess;
}

/** YYYY-MM-DD of an instant in the branch timezone. */
export function localDateKey(instant: Date | number | string, timeZone: string): string {
  const d = typeof instant === "string" ? new Date(instant) : instant;
  const p = zonedParts(d, timeZone);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

/** Parses "HH:MM" (24h). Returns null for empty or invalid input. */
export function parseClock(value: unknown): { hour: number; minute: number } | null {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(value ?? "").trim());
  if (!m) return null;
  return { hour: Number(m[1]), minute: Number(m[2]) };
}

/** UTC instant of a clock time on the local calendar day `dayOffset` days after `instant`'s local day. */
function clockOnLocalDay(instant: number, clock: { hour: number; minute: number }, timeZone: string, dayOffset = 0): number {
  const p = zonedParts(instant, timeZone);
  const base = new Date(Date.UTC(p.year, p.month - 1, p.day + dayOffset));
  return zonedTimeToUtc(base.getUTCFullYear(), base.getUTCMonth() + 1, base.getUTCDate(), clock.hour, clock.minute, timeZone);
}

interface ParcelSchedule {
  /** Approximate gate-to-room transfer cutoff, "HH:MM". Null when not configured. */
  transferCutoff: { hour: number; minute: number } | null;
  /** Approximate collection window start, "HH:MM". Null when not configured. */
  collectionStart: { hour: number; minute: number } | null;
  /** Approximate collection window end, "HH:MM". Null when not configured. */
  collectionEnd: { hour: number; minute: number } | null;
  timeZone: string;
}

/**
 * When does a parcel become available for student collection?
 *
 * Rules taken from the confirmed requirements:
 *  - A parcel received at or before the day's transfer cutoff can be collected in that day's
 *    collection window (or immediately if it reaches the room during the window).
 *  - A parcel received after the cutoff may be physically transferred, but stays unavailable
 *    until the NEXT collection window.
 *  - If it reaches the room after today's window has ended, it waits for the next window.
 *
 * Returns null when the branch schedule is not configured: the parcel must then be released
 * by a supervisor (safe, non-destructive default — see decision register item 3).
 */
export function computeAvailableFrom(input: { receivedAt: number; acceptedAt: number; schedule: ParcelSchedule }): number | null {
  const { receivedAt, acceptedAt, schedule } = input;
  const { transferCutoff, collectionStart, collectionEnd, timeZone } = schedule;
  if (!transferCutoff || !collectionStart || !collectionEnd) return null;

  const cutoffOnReceiptDay = clockOnLocalDay(receivedAt, transferCutoff, timeZone, 0);
  // Missed the cutoff → earliest is the next local day's window; otherwise the receipt day's window.
  const dayOffset = receivedAt > cutoffOnReceiptDay ? 1 : 0;
  let windowStart = clockOnLocalDay(receivedAt, collectionStart, timeZone, dayOffset);
  let windowEnd = clockOnLocalDay(receivedAt, collectionEnd, timeZone, dayOffset);
  if (windowEnd <= windowStart) windowEnd += 24 * 60 * 60 * 1000; // window crossing midnight

  // The parcel can never be collectable before it physically reaches the parcel room.
  // If it reached the room after that window closed, move to the following day's window.
  let guard = 0;
  while (acceptedAt >= windowEnd && guard < 400) {
    windowStart += 24 * 60 * 60 * 1000;
    windowEnd += 24 * 60 * 60 * 1000;
    guard += 1;
  }
  return Math.max(windowStart, acceptedAt);
}

export function isWithinWindow(now: number, schedule: ParcelSchedule): boolean | null {
  if (!schedule.collectionStart || !schedule.collectionEnd) return null;
  const start = clockOnLocalDay(now, schedule.collectionStart, schedule.timeZone, 0);
  let end = clockOnLocalDay(now, schedule.collectionEnd, schedule.timeZone, 0);
  if (end <= start) end += 86400000;
  return now >= start && now < end;
}
