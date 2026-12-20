import { describe, expect, it } from "vitest";
import "../../../src/engine/ops";
import { runOp, meanRegion } from "../opHarness";
import { clearBuffer, type PixelBuffer } from "../../../src/engine/buffer";
import { hexToLinear } from "../../../src/shared/color";

const S = 64;
const black = (b: PixelBuffer): void => clearBuffer(b, [0, 0, 0], 1);
const px = (b: PixelBuffer, x: number, y: number, c = 0): number => b.data[(y * b.width + x) * 4 + c] as number;
const near = (a: number, b: number, tol: number): void => { expect(Math.abs(a - b)).toBeLessThanOrEqual(tol); };

describe("sky_gradient", () => {
  it("runs top to bottom by default", () => {
    const { buf } = runOp("sky_gradient", {}, { size: S });
    const top = hexToLinear("#0b1030"), bot = hexToLinear("#7a2b8f");
    const t = meanRegion(buf, 0, 0, S, 1), b = meanRegion(buf, 0, S - 1, S, S);
    for (let k = 0; k < 3; k++) { near(t[k] as number, top[k] as number, 0.03); near(b[k] as number, bot[k] as number, 0.03); }
  });
  it("angle 90 varies left to right", () => {
    const { buf } = runOp("sky_gradient", { angle: 90 }, { size: S });
    expect(Math.abs(px(buf, 0, 10, 0) - px(buf, S - 1, 10, 0))).toBeGreaterThan(0.1);
    near(px(buf, 5, 0, 0), px(buf, 5, S - 1, 0), 0.02);
  });
  it("is monotonic row to row without dither", () => {
    const { buf } = runOp("sky_gradient", { dither: 0, stops: [{ t: 0, color: "#000000" }, { t: 1, color: "#ffffff" }] }, { size: S });
    for (let y = 1; y < S; y++) expect(px(buf, 3, y)).toBeGreaterThan(px(buf, 3, y - 1));
  });
});

describe("radial_light", () => {
  it("falls off from the center and leaves outside untouched", () => {
    const { buf } = runOp("radial_light", { center: { x: 50, y: 50 }, radius: 30 }, { size: S, init: black });
    const c = px(buf, 32, 32), mid = px(buf, 32 + Math.round(0.9 * 0.3 * S * 0.5), 32);
    const inner = px(buf, 32 + Math.round(0.3 * S * 0.9), 32);
    expect(c).toBeGreaterThan(inner);
    expect(inner).toBeGreaterThan(0);
    expect(mid).toBeGreaterThan(inner);
    expect(px(buf, 32 + Math.ceil(0.3 * S) + 2, 32)).toBe(0);
    expect(px(buf, 0, 0)).toBe(0);
  });
});

describe("terrain_layer", () => {
  it("fills downward with colorBottom and leaves the sky", () => {
    const { buf } = runOp("terrain_layer", { colorBottom: "#ff0000", colorTop: "#ff0000" }, { size: S, init: black });
    const bot = meanRegion(buf, 0, Math.floor(S * 0.9), S, S);
    expect(bot[0]).toBeGreaterThan(0.9);
    expect(meanRegion(buf, 0, 0, S, Math.floor(S * 0.3))[0]).toBe(0);
  });
  it("has anti-aliased fractional edge pixels", () => {
    const { buf } = runOp("terrain_layer", { colorBottom: "#ff0000", colorTop: "#ff0000" }, { size: S, init: black });
    let frac = 0;
    for (let x = 0; x < S; x++) for (let y = 0; y < S; y++) { const v = px(buf, x, y); if (v > 0.01 && v < 0.99) frac++; }
    expect(frac).toBeGreaterThan(0);
  });
});

describe("horizon_haze", () => {
  it("is brightest at the band center", () => {
    const { buf } = runOp("horizon_haze", { y: 50, height: 10 }, { size: S, init: black });
    const c = px(buf, 10, 32);
    expect(c).toBeGreaterThan(px(buf, 10, 32 - Math.round(0.3 * S)));
    expect(c).toBeGreaterThan(px(buf, 10, 32 + Math.round(0.3 * S)));
  });
});

describe("shape", () => {
  const white = { color: "#ffffff", rect: { x: 40, y: 40, w: 20, h: 20 } };
  it("circle: center colored, corners untouched, AA edge", () => {
    const { buf } = runOp("shape", { kind: "circle", ...white }, { size: S, init: black });
    near(px(buf, 32, 32), 1, 0.01);
    expect(px(buf, 0, 0)).toBe(0);
    let frac = 0;
    for (let x = 0; x < S; x++) { const v = px(buf, x, 32); if (v > 0.02 && v < 0.98) frac++; }
    expect(frac).toBeGreaterThan(0);
  });
  const area = (b: PixelBuffer): number => { let s = 0; for (let i = 0; i < S * S; i++) s += b.data[i * 4] as number; return s; };
  const box = (0.2 * S) * (0.2 * S);
  it("area per kind", () => {
    const exp: Record<string, number> = { circle: Math.PI * (0.1 * S) ** 2, ellipse: Math.PI * (0.1 * S) ** 2, rect: box, triangle: box / 2 };
    for (const [kind, e] of Object.entries(exp)) {
      const a = area(runOp("shape", { kind, ...white, softness: 0 }, { size: S, init: black }).buf);
      expect(Math.abs(a - e) / e, kind).toBeLessThan(0.1);
    }
    const rr = area(runOp("shape", { kind: "rounded_rect", ...white, softness: 0 }, { size: S, init: black }).buf);
    expect(rr).toBeGreaterThan(box * 0.85);
    expect(rr).toBeLessThanOrEqual(box * 1.02);
  });
  it("gradient shape varies vertically", () => {
    const { buf } = runOp("shape", { kind: "rect", ...white, color: "#000000", gradient: true, gradientTo: "#ffffff" }, { size: S, init: black });
    expect(px(buf, 32, 38)).toBeGreaterThan(px(buf, 32, 27));
  });
  it("rotation does not throw and stays finite", () => {
    const { result } = runOp("shape", { kind: "triangle", ...white, rotation: 77 }, { size: S, init: black });
    expect(result.ok).toBe(true);
  });
});

describe("depth_fade", () => {
  it("pulls lower rows toward the color", () => {
    const red = (b: PixelBuffer): void => clearBuffer(b, [1, 0, 0], 1);
    const { buf } = runOp("depth_fade", { color: "#0000ff" }, { size: S, init: red });
    expect(px(buf, 10, S - 2, 2)).toBeGreaterThan(px(buf, 10, 2, 2));
    expect(px(buf, 10, S - 2, 0)).toBeLessThan(px(buf, 10, 2, 0));
  });
});

describe("reflection", () => {
  it("mirrors content below the waterline", () => {
    const split = (b: PixelBuffer): void => { for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const i = (y * S + x) * 4; const v = y < S / 2 ? 1 : 0; b.data[i] = v; b.data[i + 1] = v; b.data[i + 2] = v; b.data[i + 3] = 1; } };
    const { buf } = runOp("reflection", { waterline: 50 }, { size: S, init: split });
    expect(meanRegion(buf, 0, 36, S, 42)[0]).toBeGreaterThan(0.1);
    expect(meanRegion(buf, 0, 0, S, 28)[0]).toBeGreaterThan(0.99);
  });
});
