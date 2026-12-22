import type { OperationSpec } from "../../registry";
import type { LinearColor } from "../../../shared/color";
import { linearToOklab } from "../../../shared/color";
import { clamp01, labToGamut } from "./util";

const LUT_N = 512;

export const paletteMap: OperationSpec<{ stops: LinearColor[]; strength: number }> = {
  name: "palette_map",
  family: "expression",
  summary: "Gradient-map the image by lightness onto a list of colors.",
  params: {
    stops: { type: "colors", default: ["p0", "p1", "p2"], minItems: 2, maxItems: 8, desc: "gradient colors, dark to light (#rrggbb or p0..p7)" },
    strength: { type: "number", default: 0.7, min: 0, max: 1, desc: "blend of mapped result over original" },
  },
  cost: "low",
  mode: "filter",
  run(ctx, p) {
    let stops = p.stops;
    if (stops.length === 0) stops = [[0, 0, 0], [1, 1, 1]];
    else if (stops.length === 1) stops = [stops[0]!, stops[0]!];
    const labs = stops.map((c) => linearToOklab(c));
    const n = labs.length;
    const lut = new Float32Array(LUT_N * 3);
    for (let k = 0; k < LUT_N; k++) {
      const t = (k / (LUT_N - 1)) * (n - 1);
      const i0 = Math.min(n - 2, Math.floor(t));
      const f = t - i0;
      const A = labs[i0]!, B = labs[i0 + 1]!;
      labToGamut(A[0] + (B[0] - A[0]) * f, A[1] + (B[1] - A[1]) * f, A[2] + (B[2] - A[2]) * f, lut, k * 3);
    }
    const src = ctx.buf.data, dst = ctx.layer;
    const s = p.strength;
    // Allocation-free lightness (same arithmetic as linearToOklab()[0]); equal consecutive pixels reuse the result.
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
      const L = clamp01(0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_);
      const pos = L * (LUT_N - 1);
      const k0 = Math.min(LUT_N - 2, Math.floor(pos));
      const f = pos - k0;
      for (let c = 0; c < 3; c++) {
        const m = lut[k0 * 3 + c]! * (1 - f) + lut[(k0 + 1) * 3 + c]! * f;
        dst[i + c] = clamp01(src[i + c]! + (m - src[i + c]!) * s);
      }
      dst[i + 3] = 1;
      pr = r; pg = g; pb = bl;
      o0 = dst[i]!; o1 = dst[i + 1]!; o2 = dst[i + 2]!;
    }
  },
};
