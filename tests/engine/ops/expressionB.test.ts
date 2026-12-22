import { describe, expect, it } from "vitest";
import "../../../src/engine/ops";
import { hashBuf, meanRegion, runOp, defaultInit } from "../opHarness";
import { createBuffer, type PixelBuffer } from "../../../src/engine/buffer";
import { createRng } from "../../../src/shared/rng";

const luma = (d: Float32Array, i: number): number => 0.2126 * (d[i] as number) + 0.7152 * (d[i + 1] as number) + 0.0722 * (d[i + 2] as number);
const noiseInit = (b: PixelBuffer): void => {
  const r = createRng(99);
  for (let i = 0; i < b.data.length; i += 4) { b.data[i] = r.next(); b.data[i + 1] = r.next(); b.data[i + 2] = r.next(); b.data[i + 3] = 1; }
};
const checkerInit = (b: PixelBuffer): void => {
  for (let y = 0; y < b.height; y++) for (let x = 0; x < b.width; x++) {
    const v = (x + y) % 2, i = (y * b.width + x) * 4;
    b.data[i] = v; b.data[i + 1] = v; b.data[i + 2] = v; b.data[i + 3] = 1;
  }
};
const std = (b: PixelBuffer): number => {
  let m = 0, n = 0; for (let i = 0; i < b.data.length; i += 4) { m += b.data[i] as number; n++; }
  m /= n; let s = 0; for (let i = 0; i < b.data.length; i += 4) s += ((b.data[i] as number) - m) ** 2;
  return Math.sqrt(s / n);
};
const meanAll = (b: PixelBuffer): number => meanRegion(b, 0, 0, b.width, b.height)[0];
const initHash = (init: (b: PixelBuffer) => void = defaultInit, size = 64): string => { const b = createBuffer(size, size); init(b); return hashBuf(b); };

describe("pixel_sort", () => {
  for (const reverse of [false, true]) {
    it(`vertical sort orders every column (reverse=${reverse}) and keeps the luma multiset`, () => {
      const before = createBuffer(64, 64); noiseInit(before);
      const { buf } = runOp("pixel_sort", { angle: "90", thresholdLo: 0, thresholdHi: 1, reverse }, { init: noiseInit });
      for (let x = 0; x < 64; x++) {
        const col: number[] = [], colBefore: number[] = [];
        for (let y = 0; y < 64; y++) { col.push(luma(buf.data, (y * 64 + x) * 4)); colBefore.push(luma(before.data, (y * 64 + x) * 4)); }
        for (let y = 1; y < 64; y++) {
          if (reverse) expect(col[y] as number).toBeLessThanOrEqual((col[y - 1] as number) + 1e-4);
          else expect(col[y] as number).toBeGreaterThanOrEqual((col[y - 1] as number) - 1e-4);
        }
        const a = [...col].sort((p, q) => p - q), b = [...colBefore].sort((p, q) => p - q);
        for (let k = 0; k < 64; k++) expect(a[k] as number).toBeCloseTo(b[k] as number, 4);
      }
    });
  }
  it("threshold leaves out-of-range pixels in place", () => {
    const { buf } = runOp("pixel_sort", { angle: "0", thresholdLo: 2, thresholdHi: 3 } , { init: noiseInit });
    expect(hashBuf(buf)).toBe(initHash(noiseInit));
  });
});

describe("warp", () => {
  it("strength 0 is identity", () => {
    expect(hashBuf(runOp("warp", { strength: 0 }, { init: noiseInit }).buf)).toBe(initHash(noiseInit));
  });
  it("strength 4 changes the image but keeps the mean", () => {
    const { buf } = runOp("warp", { strength: 4 }, { init: noiseInit });
    expect(hashBuf(buf)).not.toBe(initHash(noiseInit));
    const b0 = createBuffer(64, 64); noiseInit(b0);
    expect(Math.abs(meanAll(buf) - meanAll(b0))).toBeLessThan(0.05);
  });
});

describe("swirl", () => {
  it("angle 0 is identity", () => {
    expect(hashBuf(runOp("swirl", { angle: 0 }).buf)).toBe(initHash());
  });
  it("leaves pixels outside the radius unchanged", () => {
    const b0 = createBuffer(64, 64); defaultInit(b0);
    const { buf } = runOp("swirl", { center: { x: 50, y: 50 }, radius: 20, angle: 300 });
    expect(hashBuf(buf)).not.toBe(initHash());
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
      if (Math.hypot(x - 32, y - 32) > 20 * 0.64 + 1.5) {
        for (let k = 0; k < 4; k++) expect(buf.data[(y * 64 + x) * 4 + k]).toBeCloseTo(b0.data[(y * 64 + x) * 4 + k] as number, 5);
      }
    }
  });
});

describe("ripple", () => {
  it("amplitude 0 is identity", () => {
    expect(hashBuf(runOp("ripple", { amplitude: 0 }).buf)).toBe(initHash());
  });
  it("amplitude > 0 changes the image", () => {
    expect(hashBuf(runOp("ripple", { amplitude: 3 }, { init: noiseInit }).buf)).not.toBe(initHash(noiseInit));
  });
});

describe("blur", () => {
  it("reduces std of a checkerboard and preserves the mean", () => {
    const b0 = createBuffer(64, 64); checkerInit(b0);
    const { buf } = runOp("blur", { radius: 3 }, { init: checkerInit });
    expect(std(buf)).toBeLessThan(std(b0) * 0.5);
    expect(Math.abs(meanAll(buf) - meanAll(b0))).toBeLessThan(1e-3);
  });
});

describe("glow", () => {
  const square = (b: PixelBuffer): void => {
    for (let i = 0; i < b.data.length; i += 4) { b.data[i] = 0; b.data[i + 1] = 0; b.data[i + 2] = 0; b.data[i + 3] = 1; }
    for (let y = 30; y < 34; y++) for (let x = 30; x < 34; x++) { const i = (y * 64 + x) * 4; b.data[i] = 1; b.data[i + 1] = 1; b.data[i + 2] = 1; }
  };
  it("brightens pixels near a bright square and leaves far corners dark", () => {
    const { buf } = runOp("glow", {}, { init: square });
    expect(buf.data[(32 * 64 + 36 + 0) * 4] as number).toBeGreaterThan(0.001);
    expect(buf.data[(32 * 64 + 36) * 4] as number).toBeGreaterThan(0.001);
    for (const [x, y] of [[0, 0], [63, 0], [0, 63], [63, 63]] as const) expect(buf.data[(y * 64 + x) * 4] as number).toBeLessThan(0.01);
  });
  it("large radius (downsampled path) also glows", () => {
    const { buf } = runOp("glow", { radius: 15 }, { init: square });
    expect(buf.data[(32 * 64 + 38) * 4] as number).toBeGreaterThan(0.001);
  });
  // A mid-grey canvas with a bright square: an explicit non-additive blend must not black out the region.
  const greyWithSquare = (b: PixelBuffer): void => {
    defaultInit(b);
    for (let y = 28; y < 36; y++) for (let x = 28; x < 36; x++) { const i = (y * 64 + x) * 4; b.data[i] = 1; b.data[i + 1] = 1; b.data[i + 2] = 1; }
  };
  const meanLuma = (b: PixelBuffer): number => {
    let s = 0; for (let i = 0; i < b.data.length; i += 4) s += luma(b.data, i);
    return s / (b.data.length / 4);
  };
  const before = (() => { const b = createBuffer(64, 64); greyWithSquare(b); return meanLuma(b); })();
  for (const blend of ["add", "normal", "multiply", "screen", "lighten", "darken", "overlay", "soft_light"] as const) {
    for (const radius of [4, 15]) {
      it(`blend ${blend} (radius ${radius}) keeps the region's mean luma`, () => {
        const { buf } = runOp("glow", { radius }, { init: greyWithSquare, blend });
        expect(meanLuma(buf)).toBeGreaterThan(before * 0.8);
        for (const v of buf.data) expect(Number.isFinite(v)).toBe(true);
      });
    }
  }
  it("blend normal leaves pixels far from any highlight unchanged", () => {
    const { buf } = runOp("glow", {}, { init: square, blend: "normal" });
    const b0 = createBuffer(64, 64); square(b0);
    expect(buf.data[(2 * 64 + 2) * 4] as number).toBeCloseTo(b0.data[(2 * 64 + 2) * 4] as number, 5);
    const g = createBuffer(64, 64); greyWithSquare(g);
    const out = runOp("glow", {}, { init: greyWithSquare, blend: "normal" }).buf;
    const i = (4 * 64 + 4) * 4; // a dim pixel far from the square
    for (let c = 0; c < 3; c++) expect(out.data[i + c] as number).toBeCloseTo(g.data[i + c] as number, 4);
  });
});

describe("smudge", () => {
  it("strength 0 is identity", () => {
    expect(hashBuf(runOp("smudge", { strength: 0 }, { init: noiseInit }).buf)).toBe(initHash(noiseInit));
  });
  it("strength > 0 changes the image", () => {
    expect(hashBuf(runOp("smudge", { strength: 0.8, flow: "direction" }, { init: noiseInit }).buf)).not.toBe(initHash(noiseInit));
  });
});

describe("brush_texture", () => {
  const split = (b: PixelBuffer): void => {
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
      const i = (y * 64 + x) * 4, left = x < 32;
      b.data[i] = left ? 1 : 0; b.data[i + 1] = 0.2; b.data[i + 2] = left ? 0 : 1; b.data[i + 3] = 1;
    }
  };
  it("changes pixels near the split only", () => {
    const { buf } = runOp("brush_texture", { density: 1 }, { init: split });
    const b0 = createBuffer(64, 64); split(b0);
    let near = 0;
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
      const i = (y * 64 + x) * 4;
      const diff = Math.abs((buf.data[i] as number) - (b0.data[i] as number));
      if (Math.abs(x - 31.5) <= 8) { if (diff > 0.05) near++; }
      else expect(diff).toBeLessThanOrEqual(0.05);
    }
    expect(near).toBeGreaterThan(0);
  });
});

describe("performance (256x256)", () => {
  const cases: [string, Record<string, unknown>][] = [
    ["warp", {}], ["pixel_sort", {}], ["glow", { radius: 8 }], ["brush_texture", {}], ["blur", {}], ["smudge", {}], ["swirl", {}], ["ripple", {}],
  ];
  for (const [name, params] of cases) {
    it(`${name} < 450ms`, () => {
      runOp(name, params, { size: 256 }); // warm up
      const t0 = performance.now();
      runOp(name, params, { size: 256 });
      expect(performance.now() - t0).toBeLessThan(450);
    });
  }
});
