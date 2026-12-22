import { describe, expect, it } from "vitest";
import {
  hexToLinear, linearToHex, linearToOklab, oklabToLinear, oklabToOklch, oklchToOklab,
  mixOklab, srgbEncode, srgbDecode,
} from "../../src/shared/color";

describe("color", () => {
  it("hex round trip", () => {
    for (const h of ["#000000", "#ffffff", "#ff5fb0", "#1a2a6c", "#7a2b8f", "#9ff2e0"]) {
      expect(linearToHex(hexToLinear(h))).toBe(h);
    }
  });
  it("hex is case-insensitive and validated", () => {
    expect(linearToHex(hexToLinear("#FF5FB0"))).toBe("#ff5fb0");
    for (const bad of ["ff5fb0", "#fff", "#gggggg", "", "#ff5fb0aa"]) {
      expect(() => hexToLinear(bad)).toThrow("bad color");
    }
  });
  it("linearToHex clamps", () => {
    expect(linearToHex([2, -1, 0.5])).toBe("#ff00" + "bc");
  });
  it("srgb transfer round trip", () => {
    for (let i = 0; i <= 20; i++) {
      const v = i * 0.05;
      expect(Math.abs(srgbDecode(srgbEncode(v)) - v)).toBeLessThan(1e-6);
    }
  });
  it("oklab of white", () => {
    const [l, a, b] = linearToOklab([1, 1, 1]);
    expect(l).toBeCloseTo(1, 3);
    expect(a).toBeCloseTo(0, 3);
    expect(b).toBeCloseTo(0, 3);
  });
  it("oklab round trip", () => {
    const c = hexToLinear("#7a2b8f");
    const r = oklabToLinear(linearToOklab(c));
    c.forEach((v, i) => expect(r[i]).toBeCloseTo(v, 5));
  });
  it("oklch round trip and hue range", () => {
    const lab = linearToOklab(hexToLinear("#ff5fb0"));
    const lch = oklabToOklch(lab);
    expect(lch[2]).toBeGreaterThanOrEqual(0);
    expect(lch[2]).toBeLessThan(360);
    const back = oklchToOklab(lch);
    lab.forEach((v, i) => expect(back[i]).toBeCloseTo(v, 6));
  });
  it("mixOklab endpoints", () => {
    const a = hexToLinear("#1a2a6c");
    const b = hexToLinear("#9ff2e0");
    mixOklab(a, b, 0).forEach((v, i) => expect(v).toBeCloseTo(a[i] as number, 5));
    mixOklab(a, b, 1).forEach((v, i) => expect(v).toBeCloseTo(b[i] as number, 5));
  });
});
