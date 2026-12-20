import { describe, expect, it } from "vitest";
import { type PixelBuffer } from "../../../src/engine/buffer";
import { hexToLinear } from "../../../src/shared/color";
import { hashBuf, runOp } from "../opHarness";

const black = (b: PixelBuffer): void => { b.data.fill(0); for (let i = 3; i < b.data.length; i += 4) b.data[i] = 1; };
const S = 100;
const at = (b: PixelBuffer, x: number, y: number): number[] => { const i = (y * b.width + x) * 4; return [b.data[i]!, b.data[i + 1]!, b.data[i + 2]!, b.data[i + 3]!]; };
const lumDiff = (a: number[], b: number[]): number => Math.abs(a[0]! - b[0]!) + Math.abs(a[1]! - b[1]!) + Math.abs(a[2]! - b[2]!);
const squarePts = [{ x: 20, y: 20 }, { x: 80, y: 20 }, { x: 80, y: 80 }, { x: 20, y: 80 }];
const WHITE = "#ffffff";

/** Fraction of the canvas whose colour differs from a black base. */
function areaOf(b: PixelBuffer): number {
  let s = 0;
  for (let i = 0; i < b.data.length; i += 4) s += Math.min(1, (b.data[i]! + b.data[i + 1]! + b.data[i + 2]!) / 3);
  return s / (b.width * b.height);
}

describe("freeform", () => {
  it("fills a square with ~60% area, soft edges, untouched outside", () => {
        const { buf } = runOp("freeform", { points: squarePts, smooth: false, color: WHITE }, { size: 64, init: black });
    expect(at(buf, 32, 32)).toEqual([1, 1, 1, 1]);
    expect(at(buf, 3, 3)).toEqual([0, 0, 0, 1]);
    expect(Math.abs(areaOf(buf) - 0.36)).toBeLessThan(0.03);
    let frac = 0;
    for (let i = 0; i < buf.data.length; i += 4) { const v = buf.data[i]!; if (v > 0.02 && v < 0.98) frac++; }
    expect(frac).toBeGreaterThan(0);
  });
  it("area of the 60x60 square is 36% of the canvas", () => {
    const { buf } = runOp("freeform", { points: squarePts, smooth: false, color: WHITE, softness: 0 }, { size: S, init: black });
    expect(areaOf(buf)).toBeGreaterThan(0.33);
    expect(areaOf(buf)).toBeLessThan(0.39);
  });
  it("smooth:true uses a closed Catmull-Rom curve (rounded, still a sensible area)", () => {
    const sharp = runOp("freeform", { points: squarePts, smooth: false, color: WHITE, softness: 0 }, { size: S, init: black }).buf;
    const smooth = runOp("freeform", { points: squarePts, smooth: true, color: WHITE, softness: 0 }, { size: S, init: black }).buf;
    expect(hashBuf(smooth)).not.toBe(hashBuf(sharp));
    expect(areaOf(smooth)).toBeGreaterThan(0.25);
    // sharp square corner pixel is covered by the sharp shape, but the round blob stays inside its bulged hull
    expect(at(smooth, 50, 50)).toEqual([1, 1, 1, 1]);
    expect(at(smooth, 50, 15)[0]).toBeGreaterThan(0.5); // Catmull-Rom bulges past the straight edge
  });
  it("shades the light side closer to color than the far side", () => {
    const { buf } = runOp("freeform", { points: squarePts, smooth: false, color: WHITE, shadeColor: ["#000000"], lightAngle: 315, softness: 0 }, { size: S, init: black });
    const lit = at(buf, 28, 28), far = at(buf, 72, 72);
    const white = hexToLinear(WHITE);
    expect(lumDiff(lit, [...white, 1])).toBeLessThan(lumDiff(far, [...white, 1]));
    expect(lit[0]!).toBeGreaterThan(far[0]!);
  });
  it("rim light brightens the lit edge", () => {
    const dark = "#303030";
    const a = runOp("freeform", { points: squarePts, smooth: false, color: dark, rim: 0, softness: 0 }, { size: S, init: black }).buf;
    const b = runOp("freeform", { points: squarePts, smooth: false, color: dark, rim: 1, lightAngle: 315, softness: 0 }, { size: S, init: black }).buf;
    expect(at(b, 21, 50)[0]!).toBeGreaterThan(at(a, 21, 50)[0]!);
    expect(at(b, 78, 50)[0]!).toBeLessThanOrEqual(at(a, 78, 50)[0]! + 1e-6);
  });
});

describe("stroke_path", () => {
  const line = [{ x: 10, y: 50 }, { x: 90, y: 50 }];
  it("paints the line and leaves distant pixels", () => {
    const { buf } = runOp("stroke_path", { points: line, width: 4, taper: 0, color: WHITE, jitter: 0 }, { size: S, init: black });
    expect(at(buf, 50, 50)[0]).toBeGreaterThan(0.95);
    expect(at(buf, 50, 40)).toEqual([0, 0, 0, 1]);
  });
  it("taper makes the end thinner", () => {
    const { buf } = runOp("stroke_path", { points: line, width: 6, taper: 1, color: WHITE, jitter: 0 }, { size: S, init: black });
    const count = (x0: number, x1: number): number => { let n = 0; for (let y = 0; y < S; y++) for (let x = x0; x < x1; x++) if (at(buf, x, y)[0]! > 0.5) n++; return n; };
    expect(count(82, 90)).toBeLessThan(count(10, 18));
  });
  it("has antialiased edges", () => {
    const { buf } = runOp("stroke_path", { points: line, width: 4, color: WHITE, jitter: 0 }, { size: S, init: black });
    let frac = 0;
    for (let y = 0; y < S; y++) { const v = at(buf, 50, y)[0]!; if (v > 0.05 && v < 0.95) frac++; }
    expect(frac).toBeGreaterThan(0);
  });
});

describe("organic_growth", () => {
  it("changes pixels above the origin, deterministically per seed", () => {
    const run = (seed: number) => runOp("organic_growth", {}, { size: 128, seed, init: black });
    const a = run(3), b = run(3), c = run(4);
    expect(hashBuf(a.buf)).toBe(hashBuf(b.buf));
    expect(hashBuf(a.buf)).not.toBe(hashBuf(c.buf));
    let changed = 0;
    for (let y = 0; y < 100; y++) for (let x = 0; x < 128; x++) if (at(a.buf, x, y)[0]! + at(a.buf, x, y)[1]! + at(a.buf, x, y)[2]! > 0.01) changed++;
    expect(changed).toBeGreaterThan(50);
  });
  it("runs within budget at 256^2", () => {
    const t0 = performance.now();
    runOp("organic_growth", { generations: 7, branchiness: 1 }, { size: 256, init: black });
    expect(performance.now() - t0).toBeLessThan(450);
  });
  it("tipColor changes the result", () => {
    const a = runOp("organic_growth", {}, { size: 96, init: black }).buf;
    const b = runOp("organic_growth", { tipColor: ["#ffff00"] }, { size: 96, init: black }).buf;
    expect(hashBuf(a)).not.toBe(hashBuf(b));
  });
});

describe("blob_cluster", () => {
  it("only changes pixels inside area expanded by sizeMax", () => {
    const area = { x: 30, y: 30, w: 30, h: 30 };
    const { buf } = runOp("blob_cluster", { count: 8, area, sizeMin: 3, sizeMax: 8, colors: [WHITE], merge: 0.8 }, { size: S, init: black });
    let n = 0;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      if (at(buf, x, y)[0]! > 0) {
        n++;
        const ux = x + 0.5, uy = y + 0.5;
        expect(ux).toBeGreaterThanOrEqual(area.x - 8);
        expect(ux).toBeLessThanOrEqual(area.x + area.w + 8);
        expect(uy).toBeGreaterThanOrEqual(area.y - 8);
        expect(uy).toBeLessThanOrEqual(area.y + area.h + 8);
      }
    }
    expect(n).toBeGreaterThan(30);
  });
  it("has soft, fractional edges", () => {
    const { buf } = runOp("blob_cluster", { count: 1, sizeMin: 10, sizeMax: 10 }, { size: S, init: black });
    let frac = 0;
    for (let i = 0; i < buf.data.length; i += 4) { const v = buf.data[i]!; if (v > 0.03 && v < 0.97 && buf.data[i]! > 0) frac++; }
    expect(frac).toBeGreaterThan(8);
  });
});

describe("scatter", () => {
  it("count 50 yields 10..50 soft local maxima", () => {
    const { buf } = runOp("scatter", { count: 50 }, { size: S, init: black });
    let maxima = 0;
    for (let y = 1; y < S - 1; y++) for (let x = 1; x < S - 1; x++) {
      const v = at(buf, x, y)[0]!;
      if (v < 0.1) continue;
      let ok = true;
      for (let dy = -1; dy <= 1 && ok; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && at(buf, x + dx, y + dy)[0]! >= v) { ok = false; break; }
      if (ok) maxima++;
    }
    expect(maxima).toBeGreaterThanOrEqual(10);
    expect(maxima).toBeLessThanOrEqual(50);
  });
  it("glow adds a halo", () => {
    const a = runOp("scatter", { count: 3, glow: 0 }, { size: S, init: black }).buf;
    const b = runOp("scatter", { count: 3, glow: 1 }, { size: S, init: black }).buf;
    expect(areaOf(b)).toBeGreaterThan(areaOf(a));
  });
});

describe("robustness", () => {
  it("handles extreme params without errors", () => {
    for (const [op, p] of [
      ["blob_cluster", { count: 24, sizeMin: 40, sizeMax: 1 }],
      ["scatter", { count: 2000, sizeMin: 10, sizeMax: 0.1 }],
      ["organic_growth", { origins: [{ x: -10, y: 110 }, { x: 50, y: 50 }], generations: 7, branchiness: 1, thickness: 8 }],
      ["stroke_path", { points: [{ x: 5, y: 5 }, { x: 5, y: 5 }], width: 20, softness: 5, jitter: 1 }],
      ["freeform", { points: [{ x: 5, y: 5 }, { x: 5, y: 5 }, { x: 5, y: 5 }], smooth: true, rim: 1, shadeColor: ["#fff"] }],
    ] as const) {
      const { result, buf } = runOp(op, p as Record<string, unknown>, { size: 64 });
      expect(result.error, op).toBeUndefined();
      for (const v of buf.data) expect(Number.isFinite(v) && v >= 0 && v <= 1).toBe(true);
    }
  });
});

describe("scatter cost and determinism", () => {
  it("worst case (2000 dots, sizeMax 20, glow) at 256^2 stays well under budget", () => {
    const t0 = performance.now();
    runOp("scatter", { count: 2000, sizeMin: 20, sizeMax: 20, glow: 1 }, { size: 256, init: black });
    expect(performance.now() - t0).toBeLessThan(500);
  });
  it("scatter and blob_cluster are deterministic per seed and differ across seeds", () => {
    for (const op of ["scatter", "blob_cluster"]) {
      const h = (seed: number): string => hashBuf(runOp(op, {}, { size: 64, seed, init: black }).buf);
      expect(h(7)).toBe(h(7));
      expect(h(7)).not.toBe(h(8));
    }
  });
});
