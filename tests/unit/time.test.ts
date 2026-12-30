import { describe, expect, it } from "vitest";
import { computeAvailableFrom, localDateKey, parseClock, zonedTimeToUtc } from "@/lib/shared/time";
import { normaliseMemberId, normaliseRoom } from "@/lib/shared/validation";

const tz = "Asia/Kolkata";
const ist = (d: string, hh: number, mm: number) => zonedTimeToUtc(Number(d.slice(0, 4)), Number(d.slice(5, 7)), Number(d.slice(8, 10)), hh, mm, tz);
const schedule = { transferCutoff: parseClock("17:30"), collectionStart: parseClock("18:00"), collectionEnd: parseClock("20:00"), timeZone: tz };

describe("collection window", () => {
  it("before the cutoff → same day's window", () => {
    const r = computeAvailableFrom({ receivedAt: ist("2026-12-26", 10, 0), acceptedAt: ist("2026-12-26", 11, 0), schedule });
    expect(r).toBe(ist("2026-12-26", 18, 0));
  });
  it("accepted during the window → immediately available", () => {
    const r = computeAvailableFrom({ receivedAt: ist("2026-12-26", 10, 0), acceptedAt: ist("2026-12-26", 18, 30), schedule });
    expect(r).toBe(ist("2026-12-26", 18, 30));
  });
  it("after the cutoff → next day's window, even if transferred tonight", () => {
    const r = computeAvailableFrom({ receivedAt: ist("2026-12-26", 17, 45), acceptedAt: ist("2026-12-26", 18, 10), schedule });
    expect(r).toBe(ist("2026-12-27", 18, 0));
  });
  it("transferred after today's window closed → next window", () => {
    const r = computeAvailableFrom({ receivedAt: ist("2026-12-26", 9, 0), acceptedAt: ist("2026-12-26", 21, 0), schedule });
    expect(r).toBe(ist("2026-12-27", 18, 0));
  });
  it("received at 2 AM (24/7 gate) → that day's window", () => {
    const r = computeAvailableFrom({ receivedAt: ist("2026-12-27", 2, 0), acceptedAt: ist("2026-12-27", 9, 0), schedule });
    expect(r).toBe(ist("2026-12-27", 18, 0));
  });
  it("unconfigured schedule → null (supervisor release)", () => {
    expect(computeAvailableFrom({ receivedAt: Date.now(), acceptedAt: Date.now(), schedule: { ...schedule, collectionStart: null } })).toBeNull();
  });
  it("local date keys use the branch timezone", () => {
    expect(localDateKey(ist("2026-12-26", 23, 59), tz)).toBe("2026-12-26");
    expect(localDateKey(ist("2026-12-27", 0, 1), tz)).toBe("2026-12-27");
  });
});

describe("input normalisation", () => {
  it("member IDs and rooms are trimmed, upper-cased and validated", () => {
    expect(normaliseMemberId(" gur-1001 ")).toBe("GUR-1001");
    expect(normaliseMemberId("12 34")).toBe("1234");
    expect(normaliseMemberId("a--b")).toBeNull();
    expect(normaliseMemberId("")).toBeNull();
    expect(normaliseRoom("b-204")).toBe("B-204");
    expect(normaliseRoom("<script>")).toBeNull();
  });
});
