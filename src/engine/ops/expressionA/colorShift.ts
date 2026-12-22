import type { OperationSpec } from "../../registry";
import { clamp01 } from "./util";

const lin = new Float64Array(3);
/** Allocation-free oklabToLinear into `lin` (same arithmetic as shared/color). */
function toLinear(L: number, a: number, b: number): boolean {
  const l = Math.pow(L + 0.3963377774 * a + 0.2158037573 * b, 3);
  const m = Math.pow(L - 0.1055613458 * a - 0.0638541728 * b, 3);
  const s = Math.pow(L - 0.0894841775 * a - 1.291485548 * b, 3);
  const r = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const bl = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
  lin[0] = r; lin[1] = g; lin[2] = bl;
  return r >= -1e-4 && r <= 1.0001 && g >= -1e-4 && g <= 1.0001 && bl >= -1e-4 && bl <= 1.0001;
}

export const colorShift: OperationSpec<{ hue: number; lightness: number; chroma: number }> = {
  name: "color_shift",
  family: "expression",
  summary: "Rotate hue and shift lightness/chroma in OKLCH.",
  params: {
    hue: { type: "number", default: 20, min: -180, max: 180, desc: "hue rotation in degrees" },
    lightness: { type: "number", default: 0, min: -0.5, max: 0.5, desc: "OKLab lightness offset" },
    chroma: { type: "number", default: 0, min: -0.3, max: 0.3, desc: "chroma offset" },
  },
  cost: "medium",
  mode: "filter",
  run(ctx, p) {
    const src = ctx.buf.data, dst = ctx.layer;
    const rad = (p.hue * Math.PI) / 180;
    const cs = Math.cos(rad), sn = Math.sin(rad);
    // Allocation-free per-pixel path (same arithmetic as linearToOklab / oklabToLinear, so output is
    // bit-identical); out-of-gamut pixels use an allocation-free labToGamut equivalent. Consecutive equal pixels reuse the result.
    let pr = NaN, pg = NaN, pb = NaN, o0 = 0, o1 = 0, o2 = 0;
    for (let i = 0; i < src.length; i += 4) {
      const r = src[i]!, g = src[i + 1]!, bl = src[i + 2]!;
      if (r === pr && g === pg && bl === pb) {
        dst[i] = o0; dst[i + 1] = o1; dst[i + 2] = o2; dst[i + 3] = 1;
        continue;
      }
      const l_ = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * bl);
      const m_ = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * bl);
      const s_ = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * bl);
      const L = 0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_;
      const a = 1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_;
      const b = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_;
      const C = Math.hypot(a, b);
      const nC = Math.max(0, C + p.chroma);
      const k = C > 1e-6 ? nC / C : 0;
      let na = (a * cs - b * sn) * k, nb = (a * sn + b * cs) * k;
      if (C <= 1e-6 && nC > 0) { na = nC * cs; nb = nC * sn; }
      const Lc = clamp01(L + p.lightness);
      // Same gamut mapping as labToGamut (7-step chroma bisection, then clamp), without allocations.
      if (!toLinear(Lc, na, nb)) {
        let lo = 0, hi = 1;
        for (let n = 0; n < 7; n++) {
          const mid = (lo + hi) / 2;
          if (toLinear(Lc, na * mid, nb * mid)) lo = mid; else hi = mid;
        }
        toLinear(Lc, na * lo, nb * lo);
      }
      dst[i] = clamp01(lin[0]!); dst[i + 1] = clamp01(lin[1]!); dst[i + 2] = clamp01(lin[2]!);
      dst[i + 3] = 1;
      pr = r; pg = g; pb = bl;
      o0 = dst[i]!; o1 = dst[i + 1]!; o2 = dst[i + 2]!;
    }
  },
};
