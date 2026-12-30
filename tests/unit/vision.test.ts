import { describe, expect, it } from "vitest";
import { extractMemberId, smoothBox } from "@/lib/client/vision";

describe("reading a Member ID off a parcel label", () => {
  it("finds the two letters + four digits pattern", () => {
    expect(extractMemberId("AMAZON\nTo: R. Kumar AG0137 Room D101")).toBe("AG0137");
  });
  it("tolerates a space and a letter O read in place of a zero", () => {
    expect(extractMemberId("member ad 01O7")).toBe("AD0107");
    expect(extractMemberId("AF 3752")).toBe("AF3752");
  });
  it("returns nothing when no ID is printed", () => {
    expect(extractMemberId("Fragile — handle with care")).toBeNull();
    expect(extractMemberId("PIN 560001")).toBeNull();
  });
});

describe("tracking frame smoothing", () => {
  it("eases toward the new reading and holds when the subject is lost", () => {
    const a = { x: 0, y: 0, w: 0.5, h: 0.5 };
    const b = { x: 0.2, y: 0.2, w: 0.5, h: 0.5 };
    const mid = smoothBox(a, b, 0.5)!;
    expect(mid.x).toBeCloseTo(0.1);
    expect(smoothBox(a, null)).toBe(a);
  });
});
