import { describe, expect, it } from "vitest";
import { WATER_HIGH, WATER_LOW, Water } from "@/lib/client/water";

/** Repeatable "random" numbers, so a failure can be replayed. */
const seeded = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};

describe("ocean water", () => {
  it("has high and low spells but never leaves its limits (the words below must stay on blue)", () => {
    for (const [seed, columns] of [[1, 59], [2, 85], [3, 103], [4, 183]]) {
      const water = new Water(columns, 14, seeded(seed));
      const crests: number[] = [];
      let low = 0;
      for (let f = 0; f < 60 * 120; f++) {
        water.advance(1 / 60);
        const heights = Array.from({ length: columns }, (_, i) => water.height(i));
        crests.push(Math.max(...heights));
        low = Math.min(low, ...heights);
        expect(heights.every((x) => Number.isFinite(x) && x <= WATER_HIGH && x >= -WATER_LOW)).toBe(true);
      }
      crests.sort((a, b) => a - b);
      const p = (q: number) => Math.round(crests[Math.floor(q * (crests.length - 1))]);
      if (process.env.SHOW_WATER) console.log(columns, "crest calm/typical/high/max", p(0.05), p(0.5), p(0.95), p(1), "low", Math.round(low));
      expect(p(0.98) - p(0.02)).toBeGreaterThan(40);
      expect(low).toBeLessThan(-20);
    }
  });

  it("a touch makes a wave that travels", () => {
    const water = new Water(100, 14, () => 0.5);
    const before = water.height(60);
    water.push(700, 260, 34);
    for (let f = 0; f < 40; f++) water.advance(1 / 60);
    expect(Math.abs(water.height(57) - before)).toBeGreaterThan(2); // 100 px away from the touch
  });
});
