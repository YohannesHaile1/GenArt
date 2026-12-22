import type { BlendMode } from "../shared/types";
import type { PixelBuffer } from "./buffer";

type Ch = (b: number, s: number) => number;

const screen = (b: number, s: number): number => b + s - b * s;

const CHANNEL: Record<BlendMode, Ch> = {
  normal: (_b, s) => s,
  multiply: (b, s) => b * s,
  screen,
  add: (b, s) => (b + s > 1 ? 1 : b + s),
  lighten: (b, s) => (b > s ? b : s),
  darken: (b, s) => (b < s ? b : s),
  overlay: (b, s) => (b <= 0.5 ? 2 * b * s : screen(2 * b - 1, s)),
  soft_light: (b, s) => {
    if (s <= 0.5) return b - (1 - 2 * s) * b * (1 - b);
    const d = b <= 0.25 ? ((16 * b - 12) * b + 4) * b : Math.sqrt(b);
    return b + (2 * s - 1) * (d - b);
  },
};

/**
 * Composites a straight-alpha layer onto buf: a = layer.a * mask * opacity (W3C compositing, linear light).
 * The mode is selected once, outside the pixel loops.
 */
export function composite(buf: PixelBuffer, layer: Float32Array, mask: Float32Array, opacity: number, mode: BlendMode): void {
  const d = buf.data;
  const n = buf.width * buf.height;
  if (mode === "normal") {
    // Fast path: no blend function call.
    for (let p = 0, i = 0; p < n; p++, i += 4) {
      let a = (layer[i + 3] as number) * (mask[p] as number) * opacity;
      if (!(a > 0)) continue;
      if (a > 1) a = 1;
      const ba = d[i + 3] as number;
      const ao = a + ba * (1 - a);
      const kb = (ba * (1 - a)) / ao;
      const ks = a / ao;
      d[i] = clamp01(ks * (layer[i] as number) + kb * (d[i] as number));
      d[i + 1] = clamp01(ks * (layer[i + 1] as number) + kb * (d[i + 1] as number));
      d[i + 2] = clamp01(ks * (layer[i + 2] as number) + kb * (d[i + 2] as number));
      d[i + 3] = ao > 1 ? 1 : ao;
    }
    return;
  }
  const f = CHANNEL[mode];
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    let a = (layer[i + 3] as number) * (mask[p] as number) * opacity;
    // !(a > 0) also skips NaN; a > 1 (e.g. Infinity) would make ao NaN.
    if (!(a > 0)) continue;
    if (a > 1) a = 1;
    const ba = d[i + 3] as number;
    const ao = a + ba * (1 - a);
    const kb = (ba * (1 - a)) / ao;
    const ks = a / ao;
    for (let c = 0; c < 3; c++) {
      const cb = d[i + c] as number;
      const cs = layer[i + c] as number;
      // Source colour mixed toward the blend result by backdrop alpha.
      const src = (1 - ba) * cs + ba * f(cb, cs);
      d[i + c] = clamp01(ks * src + kb * cb);
    }
    d[i + 3] = ao > 1 ? 1 : ao;
  }
}

/** Clamps to [0, 1]; NaN becomes 0 so it can never reach the canvas. */
function clamp01(v: number): number {
  return v > 0 ? (v < 1 ? v : 1) : 0;
}
