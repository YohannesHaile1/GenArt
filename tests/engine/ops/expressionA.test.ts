import { describe, expect, it } from "vitest";
import "../../../src/engine/ops";
import { hashBuf, runOp } from "../opHarness";
import type { PixelBuffer } from "../../../src/engine/buffer";
import { linearToOklab, oklabToOklch } from "../../../src/shared/color";

const fillAll = (c: [number, number, number]) => (b: PixelBuffer): void => {
  for (let i = 0; i < b.data.length; i += 4) { b.data[i] = c[0]; b.data[i + 1] = c[1]; b.data[i + 2] = c[2]; b.data[i + 3] = 1; }
};
const ramp = (b: PixelBuffer): void => {
  for (let y = 0; y < b.height; y++) for (let x = 0; x < b.width; x++) {
    const i = (y * b.width + x) * 4; const v = x / (b.width - 1);
    b.data[i] = v; b.data[i + 1] = v; b.data[i + 2] = v; b.data[i + 3] = 1;
  }
};
const luma = (b: PixelBuffer, x: number, y: number): number => {
  const i = (y * b.width + x) * 4; return 0.2126 * b.data[i]! + 0.7152 * b.data[i + 1]! + 0.0722 * b.data[i + 2]!;
};
const lumaStd = (b: PixelBuffer): number => {
  const n = b.width * b.height; let s = 0, s2 = 0;
  for (let y = 0; y < b.height; y++) for (let x = 0; x < b.width; x++) { const l = luma(b, x, y); s += l; s2 += l * l; }
  return Math.sqrt(Math.max(0, s2 / n - (s / n) ** 2));
};
const meanLuma = (b: PixelBuffer): number => { let s = 0; for (let y = 0; y < b.height; y++) for (let x = 0; x < b.width; x++) s += luma(b, x, y); return s / (b.width * b.height); };

describe("expressionA ops", () => {
  it("color_shift hue:180 moves red toward cyan; lightness raises L", () => {
    const { buf } = runOp("color_shift", { hue: 180, lightness: 0, chroma: 0 }, { init: fillAll([1, 0, 0]) });
    const before = oklabToOklch(linearToOklab([1, 0, 0]));
    const after = oklabToOklch(linearToOklab([buf.data[0]!, buf.data[1]!, buf.data[2]!]));
    const d = Math.abs(((after[2] - before[2] + 360) % 360) - 180);
    expect(d).toBeLessThan(5);
    const g = runOp("color_shift", { hue: 0, lightness: 0.2, chroma: 0 }, { init: fillAll([0.2, 0.2, 0.2]) }).buf;
    const L0 = linearToOklab([0.2, 0.2, 0.2])[0];
    const L1 = linearToOklab([g.data[0]!, g.data[1]!, g.data[2]!])[0];
    expect(Math.abs(L1 - L0 - 0.2)).toBeLessThan(0.03);
  });
  it("palette_map black->white keeps a ramp monotonic with black/white ends", () => {
    const { buf } = runOp("palette_map", { stops: ["p0", "p1"], strength: 1 }, { init: ramp, palette: ["#000000", "#ffffff"] });
    let prev = -1;
    for (let x = 0; x < 64; x++) { const l = luma(buf, x, 5); expect(l).toBeGreaterThanOrEqual(prev - 1e-6); prev = l; }
    expect(luma(buf, 0, 5)).toBeLessThan(0.02);
    expect(luma(buf, 63, 5)).toBeGreaterThan(0.98);
  });
  it("color_mutate amount 0 is identity; 0.5 changes but keeps luma", () => {
    const base = runOp("color_mutate", { amount: 0 }, {}).buf;
    const init = runOp("color_mutate", { amount: 0 }, { opacity: 0 }).buf;
    expect(hashBuf(base)).toBe(hashBuf(init));
    const m = runOp("color_mutate", { amount: 0.5 }, {}).buf;
    expect(hashBuf(m)).not.toBe(hashBuf(init));
    expect(Math.abs(meanLuma(m) - meanLuma(init))).toBeLessThan(0.05);
  });
  for (const kind of ["fbm", "ridged", "cellular"]) {
    it(`noise_texture ${kind} is non-uniform`, () => {
      const { buf } = runOp("noise_texture", { kind }, { init: fillAll([0, 0, 0]) });
      expect(lumaStd(buf)).toBeGreaterThan(0.01);
    });
  }
  it("noise_texture mono:false runs", () => {
    const { result } = runOp("noise_texture", { mono: false });
    expect(result.ok).toBe(true);
  });
  it("pattern stripes angle 0 varies by row, not column", () => {
    const { buf } = runOp("pattern", { kind: "stripes", angle: 0, scale: 8 }, { init: fillAll([0, 0, 0]) });
    let colVar = 0, rowVar = 0;
    for (let y = 0; y < 64; y++) { colVar += Math.abs(luma(buf, 10, y) - luma(buf, 40, y)); rowVar += Math.abs(luma(buf, 10, y) - luma(buf, 10, (y + 3) % 64)); }
    expect(colVar).toBeLessThan(1e-3);
    expect(rowVar).toBeGreaterThan(1);
  });
  for (const kind of ["dots", "waves", "hex", "moire"]) {
    it(`pattern ${kind} is non-uniform`, () => {
      const { buf } = runOp("pattern", { kind }, { init: fillAll([0, 0, 0]) });
      expect(lumaStd(buf)).toBeGreaterThan(0.01);
    });
  }
  it("vignette darkens corners vs centre", () => {
    const { buf } = runOp("vignette", {}, { init: fillAll([1, 1, 1]) });
    expect(luma(buf, 1, 1)).toBeLessThan(luma(buf, 32, 32) - 0.2);
  });
  it("contrast_curve increases std; identity is exact", () => {
    const base = runOp("contrast_curve", { contrast: 0, gamma: 1 }, { init: ramp }).buf;
    const orig = runOp("contrast_curve", {}, { init: ramp, opacity: 0 }).buf;
    for (let i = 0; i < base.data.length; i++) expect(Math.abs(base.data[i]! - orig.data[i]!)).toBeLessThan(1e-6);
    const c = runOp("contrast_curve", { contrast: 0.5 }, { init: ramp }).buf;
    expect(lumaStd(c)).toBeGreaterThan(lumaStd(orig));
  });
  for (const [name, palette] of [["1-colour", ["#336699"]], ["empty", []]] as const) {
    it(`palette_map default stops with ${name} palette is safe`, () => {
      const { buf, result } = runOp("palette_map", {}, { palette: [...palette] });
      expect(result.error).toBeUndefined();
      expect(result.ok).toBe(true);
      for (const v of buf.data) { expect(Number.isFinite(v)).toBe(true); expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); }
    });
  }
});
