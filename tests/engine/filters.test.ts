import { describe, expect, it } from "vitest";
import { boxBlurRGBA, sampleBilinear } from "../../src/engine/filters";
import { createBuffer } from "../../src/engine/buffer";

function checker(w: number, h: number): Float32Array {
  const d = new Float32Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = (x + y) % 2;
    const i = (y * w + x) * 4;
    d[i] = v; d[i + 1] = v; d[i + 2] = v; d[i + 3] = 1;
  }
  return d;
}
const mean = (d: Float32Array, c: number): number => { let s = 0, n = 0; for (let i = c; i < d.length; i += 4) { s += d[i] as number; n++; } return s / n; };
const std = (d: Float32Array, c: number): number => { const m = mean(d, c); let s = 0, n = 0; for (let i = c; i < d.length; i += 4) { s += ((d[i] as number) - m) ** 2; n++; } return Math.sqrt(s / n); };

describe("boxBlurRGBA", () => {
  const w = 32, h = 24;
  it("preserves the mean and reduces std on a checkerboard", () => {
    const src = checker(w, h), dst = new Float32Array(src.length), tmp = new Float32Array(src.length);
    boxBlurRGBA(src, dst, w, h, 2.5, tmp);
    expect(Math.abs(mean(dst, 0) - mean(src, 0))).toBeLessThan(1e-4);
    expect(std(dst, 0)).toBeLessThan(std(src, 0) * 0.5);
  });
  it("radius 0 is identity", () => {
    const src = checker(w, h), dst = new Float32Array(src.length), tmp = new Float32Array(src.length);
    boxBlurRGBA(src, dst, w, h, 0, tmp);
    expect(Array.from(dst)).toEqual(Array.from(src));
  });
  it("handles radius larger than the image without NaN", () => {
    const src = checker(w, h), dst = new Float32Array(src.length), tmp = new Float32Array(src.length);
    boxBlurRGBA(src, dst, w, h, 500, tmp);
    for (const v of dst) expect(Number.isFinite(v)).toBe(true);
  });
});

describe("sampleBilinear", () => {
  it("is exact at integer coords and interpolates between", () => {
    const b = createBuffer(2, 1);
    b.data.set([0, 0, 0, 1, 1, 1, 1, 1]);
    const o = new Float32Array(4);
    sampleBilinear(b, 1, 0, o);
    expect(o[0]).toBe(1);
    sampleBilinear(b, 0.5, 0, o);
    expect(o[0]).toBeCloseTo(0.5, 6);
    sampleBilinear(b, -5, 9, o);
    expect(o[0]).toBe(0);
  });
});
