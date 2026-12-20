import { mixOklab, type LinearColor } from "../../../shared/color";

export const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
export const smooth = (t: number): number => { const c = clamp01(t); return c * c * (3 - 2 * c); };

/** Builds an RGB lookup table (n entries, flat r,g,b) mixing two colors in OKLab. */
export function gradientLut(a: LinearColor, b: LinearColor, n: number): Float32Array {
  const lut = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const c = mixOklab(a, b, n > 1 ? i / (n - 1) : 0);
    lut[i * 3] = clamp01(c[0]);
    lut[i * 3 + 1] = clamp01(c[1]);
    lut[i * 3 + 2] = clamp01(c[2]);
  }
  return lut;
}
