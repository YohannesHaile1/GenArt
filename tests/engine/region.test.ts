import { describe, expect, it } from "vitest";
import { buildMask } from "../../src/engine/region";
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
});
