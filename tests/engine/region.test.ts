import { describe, expect, it } from "vitest";
import { buildMask, validateRegion } from "../../src/engine/region";
import type { Region } from "../../src/shared/types";

const W = 100;
function mask(region: Region | undefined): Float32Array {
  const out = new Float32Array(W * W).fill(0.5);
  buildMask(region, W, W, out, new Float32Array(W * W));
  return out;
}
const sum = (m: Float32Array): number => m.reduce((a, b) => a + b, 0);
const at = (m: Float32Array, x: number, y: number): number => m[y * W + x] as number;

describe("buildMask", () => {
  it("all and undefined fill with 1", () => {
    expect(mask({ kind: "all" }).every((v) => v === 1)).toBe(true);
    expect(mask(undefined).every((v) => v === 1)).toBe(true);
  });
  it("rect without feather has the right area", () => {
    const m = mask({ kind: "rect", rect: { x: 25, y: 25, w: 50, h: 50 } });
    expect(Math.abs(sum(m) - 2500) / 2500).toBeLessThan(0.02);
    expect(at(m, 50, 50)).toBe(1);
    expect(at(m, 2, 2)).toBe(0);
  });
  it("rect with feather is soft and monotonic", () => {
    const m = mask({ kind: "rect", rect: { x: 25, y: 25, w: 50, h: 50 }, feather: 10 });
    expect(at(m, 25, 50)).toBeGreaterThan(0);
    expect(at(m, 25, 50)).toBeLessThan(1);
    let prev = 2;
    for (let x = 50; x >= 0; x--) {
      const v = at(m, x, 50);
      expect(v).toBeLessThanOrEqual(prev + 1e-6);
      prev = v;
    }
    expect(at(m, 50, 50)).toBe(1);
    expect(at(m, 0, 50)).toBe(0);
    expect(m.some((v) => v > 0 && v < 1)).toBe(true);
  });
  it("sub-pixel rect edges are anti-aliased", () => {
    const out = new Float32Array(64 * 64);
    buildMask({ kind: "rect", rect: { x: 0, y: 0, w: 50.8, h: 100 } }, 64, 64, out, new Float32Array(64 * 64));
    expect(out[32] as number).toBeGreaterThan(0);
    expect(out[32] as number).toBeLessThan(1);
  });
  it("ellipse area", () => {
    const m = mask({ kind: "ellipse", rect: { x: 25, y: 25, w: 50, h: 50 } });
    const expected = Math.PI * 25 * 25;
    expect(Math.abs(sum(m) - expected) / expected).toBeLessThan(0.02);
    expect(at(m, 50, 50)).toBe(1);
    expect(at(m, 26, 26)).toBe(0);
  });
  it("ellipse feather is soft", () => {
    const m = mask({ kind: "ellipse", rect: { x: 25, y: 25, w: 50, h: 50 }, feather: 10 });
    expect(at(m, 25, 50)).toBeGreaterThan(0);
    expect(at(m, 25, 50)).toBeLessThan(1);
  });
  it("polygon triangle area and anti-aliased edges", () => {
    const m = mask({ kind: "polygon", points: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 0, y: 100 }] });
    expect(Math.abs(sum(m) - 5000) / 5000).toBeLessThan(0.01);
    expect(at(m, 10, 10)).toBe(1);
    expect(at(m, 90, 90)).toBe(0);
    expect(m.some((v) => v > 0.05 && v < 0.95)).toBe(true);
  });
  it("polygon feather blurs the edge", () => {
    const m = mask({ kind: "polygon", points: [{ x: 20, y: 20 }, { x: 80, y: 20 }, { x: 80, y: 80 }, { x: 20, y: 80 }], feather: 10 });
    expect(at(m, 20, 50)).toBeGreaterThan(0.1);
    expect(at(m, 20, 50)).toBeLessThan(0.9);
    expect(at(m, 50, 50)).toBeGreaterThan(0.99);
  });
  it("degenerate regions give an empty mask", () => {
    expect(sum(mask({ kind: "polygon", points: [{ x: 0, y: 0 }, { x: 5, y: 5 }] }))).toBe(0);
    expect(sum(mask({ kind: "rect", rect: { x: 10, y: 10, w: 0, h: 10 } }))).toBe(0);
  });
  it("never produces values outside 0..1", () => {
    const m = mask({ kind: "rect", rect: { x: -20, y: -20, w: 200, h: 200 }, feather: 50 });
    expect(m.every((v) => v >= 0 && v <= 1 && Number.isFinite(v))).toBe(true);
  });
  it("feather means the same transition width for rect and polygon", () => {
    const rect = mask({ kind: "rect", rect: { x: 25, y: 25, w: 50, h: 50 }, feather: 10 });
    const poly = mask({ kind: "polygon", points: [{ x: 25, y: 25 }, { x: 75, y: 25 }, { x: 75, y: 75 }, { x: 25, y: 75 }], feather: 10 });
    const width = (m: Float32Array): number => {
      let lo = -1, hi = -1;
      for (let x = 0; x <= 50; x++) {
        const v = at(m, x, 50);
        if (lo < 0 && v >= 0.1) lo = x;
        if (hi < 0 && v >= 0.9) hi = x;
      }
      return hi - lo;
    };
    expect(Math.abs(width(rect) - width(poly))).toBeLessThanOrEqual(2);
    expect(width(poly)).toBeGreaterThan(3);
    expect(at(poly, 25, 50)).toBeGreaterThan(0.3);
    expect(at(poly, 25, 50)).toBeLessThan(0.7);
  });
});

describe("validateRegion", () => {
  it("passes through all/undefined/null", () => {
    expect(validateRegion(undefined)).toEqual({ region: { kind: "all" } });
    expect(validateRegion(null)).toEqual({ region: { kind: "all" } });
    expect(validateRegion({ kind: "all" })).toEqual({ region: { kind: "all" } });
  });
  it("coerces numeric strings and clamps", () => {
    const r = validateRegion({ kind: "rect", rect: { x: "10", y: -5, w: "50", h: 500 }, feather: "10" });
    expect(r.error).toBeUndefined();
    expect(r.region).toEqual({ kind: "rect", rect: { x: 10, y: 0, w: 50, h: 100 }, feather: 10 });
    const f = validateRegion({ kind: "ellipse", rect: { x: 0, y: 0, w: 10, h: 10 }, feather: -3 });
    expect(f.region).toMatchObject({ feather: 0 });
  });
  it("truncates polygons to 40 points and clamps coordinates", () => {
    const pts = Array.from({ length: 200 }, (_, i) => ({ x: i * 3 - 50, y: "7" }));
    const r = validateRegion({ kind: "polygon", points: pts });
    expect(r.region?.kind === "polygon" && r.region.points.length).toBe(40);
    const all = r.region?.kind === "polygon" ? r.region.points : [];
    expect(all.every((p) => p.x >= 0 && p.x <= 100 && p.y === 7)).toBe(true);
  });
  it("reports unusable regions", () => {
    const bad: unknown[] = [
      { kind: "blob" }, 5, "rect", [],
      { kind: "rect", rect: null }, { kind: "rect" }, { kind: "rect", rect: { x: "a", y: 0, w: 1, h: 1 } },
      { kind: "polygon", points: "x" }, { kind: "polygon", points: [{ x: 1, y: 1 }, { x: 2, y: 2 }] },
      { kind: "polygon", points: [{ x: 1, y: 1 }, null, "z", { x: 2 }] },
    ];
    for (const b of bad) {
      const r = validateRegion(b);
      expect(r.region, JSON.stringify(b)).toBeUndefined();
      expect(r.error).toMatch(/^invalid region: /);
    }
  });
});
