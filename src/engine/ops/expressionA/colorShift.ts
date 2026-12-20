import type { OperationSpec } from "../../registry";
import { labToGamut, linearToOklab } from "./util";

export const colorShift: OperationSpec<{ hue: number; lightness: number; chroma: number }> = {
  name: "color_shift",
  family: "expression",
  summary: "Rotate hue and shift lightness/chroma in OKLCH.",
  params: {
    hue: { type: "number", default: 20, min: -180, max: 180, desc: "hue rotation in degrees" },
    lightness: { type: "number", default: 0, min: -0.5, max: 0.5, desc: "OKLab lightness offset" },
    chroma: { type: "number", default: 0, min: -0.3, max: 0.3, desc: "chroma offset" },
  },
  cost: "low",
  mode: "filter",
  run(ctx, p) {
    const src = ctx.buf.data, dst = ctx.layer;
    const rad = (p.hue * Math.PI) / 180;
    const cs = Math.cos(rad), sn = Math.sin(rad);
    const px: [number, number, number] = [0, 0, 0];
    for (let i = 0; i < src.length; i += 4) {
      px[0] = src[i]!; px[1] = src[i + 1]!; px[2] = src[i + 2]!;
      const lab = linearToOklab(px);
      const a = lab[1], b = lab[2];
      const C = Math.hypot(a, b);
      const nC = Math.max(0, C + p.chroma);
      const k = C > 1e-6 ? nC / C : 0;
      let na = (a * cs - b * sn) * k, nb = (a * sn + b * cs) * k;
      if (C <= 1e-6 && nC > 0) { na = nC * cs; nb = nC * sn; }
      labToGamut(lab[0] + p.lightness, na, nb, dst, i);
      dst[i + 3] = 1;
    }
  },
};
