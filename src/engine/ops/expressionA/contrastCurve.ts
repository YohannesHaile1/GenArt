import type { OperationSpec } from "../../registry";
import { srgbDecode, srgbEncode } from "../../../shared/color";
import { clamp01 } from "./util";

const N = 4096;

export const contrastCurve: OperationSpec<{ contrast: number; pivot: number; gamma: number }> = {
  name: "contrast_curve",
  family: "expression",
  summary: "S-curve contrast around a pivot plus gamma.",
  params: {
    contrast: { type: "number", default: 0.3, min: -1, max: 1, desc: "-1 flatten, 1 punchy" },
    pivot: { type: "number", default: 0.5, min: 0, max: 1, desc: "tone value left unchanged (perceptual)" },
    gamma: { type: "number", default: 1, min: 0.3, max: 3, desc: ">1 brightens midtones" },
  },
  cost: "low",
  mode: "filter",
  run(ctx, p) {
    const src = ctx.buf.data, dst = ctx.layer;
    const identity = p.contrast === 0 && p.gamma === 1;
    const lut = new Float32Array(N + 1);
    if (!identity) {
      const piv = Math.min(0.999, Math.max(0.001, p.pivot));
      const k = p.contrast >= 0 ? 1 + p.contrast * 3 : 1 / (1 + -p.contrast * 3);
      const ig = 1 / p.gamma;
      for (let j = 0; j <= N; j++) {
        let v = srgbEncode(j / N);
        v = v < piv ? piv * Math.pow(v / piv, k) : 1 - (1 - piv) * Math.pow((1 - v) / (1 - piv), k);
        v = Math.pow(clamp01(v), ig);
        lut[j] = clamp01(srgbDecode(clamp01(v)));
      }
    }
    for (let i = 0; i < src.length; i += 4) {
      if (identity) {
        dst[i] = src[i]!; dst[i + 1] = src[i + 1]!; dst[i + 2] = src[i + 2]!;
      } else {
        for (let c = 0; c < 3; c++) {
          const pos = clamp01(src[i + c]!) * N;
          const k0 = Math.min(N - 1, Math.floor(pos));
          const f = pos - k0;
          dst[i + c] = lut[k0]! * (1 - f) + lut[k0 + 1]! * f;
        }
      }
      dst[i + 3] = 1;
    }
  },
};
