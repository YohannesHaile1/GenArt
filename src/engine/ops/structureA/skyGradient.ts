import type { OperationSpec } from "../../registry";
import { mixOklab, type LinearColor } from "../../../shared/color";
import { clamp01 } from "./util";

interface Stop { t: number; color: LinearColor }
const LUT_N = 512;

export const skyGradient: OperationSpec<{ stops: Stop[]; angle: number; dither: number }> = {
  name: "sky_gradient",
  family: "structure",
  summary: "Fill with a multi-stop OKLab gradient at an angle (0 = top to bottom), lightly dithered.",
  params: {
    stops: { type: "stops", default: [{ color: "#0b1030", pos: 0 }, { color: "#7a2b8f", pos: 100 }], minItems: 2, maxItems: 6, desc: "2-6 gradient stops {pos 0..100, color}" },
    angle: { type: "number", default: 0, min: 0, max: 360, desc: "gradient direction in degrees; 0 = top to bottom, 90 = left to right" },
    dither: { type: "number", default: 0.3, min: 0, max: 1, desc: "dither strength to prevent banding" },
  },
  cost: "low",
  mode: "paint",
  run(ctx, p) {
    const { w, h, layer } = ctx;
    const stops = p.stops;
    if (stops.length === 0) return;
    // Precompute the gradient ramp (flat rgb), interpolating between stops in OKLab.
    const lut = new Float32Array(LUT_N * 3);
    let si = 0;
    for (let i = 0; i < LUT_N; i++) {
      const t = i / (LUT_N - 1);
      while (si < stops.length - 1 && t > (stops[si + 1] as Stop).t) si++;
      const a = stops[si] as Stop;
      const b = stops[Math.min(si + 1, stops.length - 1)] as Stop;
      const span = b.t - a.t;
      const f = span > 1e-6 ? clamp01((t - a.t) / span) : t >= b.t ? 1 : 0;
      const c = mixOklab(a.color, b.color, f);
      lut[i * 3] = clamp01(c[0]);
      lut[i * 3 + 1] = clamp01(c[1]);
      lut[i * 3 + 2] = clamp01(c[2]);
    }
    const rad = (p.angle * Math.PI) / 180;
    const dx = Math.sin(rad), dy = Math.cos(rad);
    const extent = Math.abs(dx) * w + Math.abs(dy) * h || 1;
    const cx = w / 2, cy = h / 2;
    const amp = (p.dither * 1) / 255;
    const rng = ctx.rng;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const t = clamp01(((x + 0.5 - cx) * dx + (y + 0.5 - cy) * dy) / extent + 0.5);
        const k = Math.round(t * (LUT_N - 1)) * 3;
        const n = amp > 0 ? (rng.next() - 0.5) * amp : 0;
        const i = (y * w + x) * 4;
        layer[i] = clamp01((lut[k] as number) + n);
        layer[i + 1] = clamp01((lut[k + 1] as number) + n);
        layer[i + 2] = clamp01((lut[k + 2] as number) + n);
        layer[i + 3] = 1;
      }
    }
  },
};
