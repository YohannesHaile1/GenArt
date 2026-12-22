import { describe, expect, it } from "vitest";
import { createNoise } from "../../src/shared/noise";
import { createRng } from "../../src/shared/rng";

function grid(seed: number, f: "noise" | "fbm"): number[] {
  const n = createNoise(createRng(seed));
  const out: number[] = [];
  for (let j = 0; j < 50; j++) for (let i = 0; i < 50; i++) out.push(n[f](i * 0.37, j * 0.37));
  return out;
}

describe("noise", () => {
  it("values within [-1,1]", () => {
    for (const f of ["noise", "fbm"] as const) {
      expect(grid(1, f).every((v) => v >= -1 && v <= 1)).toBe(true);
    }
  });
  it("same seed identical, different seed differs", () => {
    expect(grid(1, "noise")).toEqual(grid(1, "noise"));
    expect(grid(1, "fbm")).toEqual(grid(1, "fbm"));
    expect(grid(1, "noise")).not.toEqual(grid(2, "noise"));
  });
  it("is smooth", () => {
    const n = createNoise(createRng(4));
    for (let j = 0; j < 50; j++) {
      for (let i = 0; i < 50; i++) {
        const x = i * 0.37;
        const y = j * 0.37;
        expect(Math.abs(n.noise(x + 0.01, y) - n.noise(x, y))).toBeLessThan(0.1);
        expect(Math.abs(n.fbm(x + 0.01, y) - n.fbm(x, y))).toBeLessThan(0.1);
      }
    }
  });
  it("is not constant", () => {
    const g = grid(1, "noise");
    expect(Math.max(...g) - Math.min(...g)).toBeGreaterThan(0.5);
  });
});
