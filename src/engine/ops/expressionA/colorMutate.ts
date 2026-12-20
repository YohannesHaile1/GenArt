import type { OperationSpec } from "../../registry";
import { labToGamut, linearToOklab } from "./util";

export const colorMutate: OperationSpec<{ scale: number; amount: number }> = {
  name: "color_mutate",
  family: "expression",
  summary: "Noise-driven local hue and chroma drift.",
  params: {
    scale: { type: "number", default: 20, min: 1, max: 100, desc: "noise feature size in canvas units" },
    amount: { type: "number", default: 0.3, min: 0, max: 1, desc: "strength of the drift" },
  },
  cost: "medium",
  mode: "filter",
  run(ctx, p) {
    const src = ctx.buf.data, dst = ctx.layer;
    const { w, h } = ctx;
    const size = Math.max(1, ctx.px(p.scale));
    const inv = 1 / size;
    const ox = ctx.rng.range(0, 1000), oy = ctx.rng.range(0, 1000);
    const hueMax = (p.amount * 60 * Math.PI) / 180;
    const px: [number, number, number] = [0, 0, 0];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        if (p.amount <= 0) {
          dst[i] = src[i]!; dst[i + 1] = src[i + 1]!; dst[i + 2] = src[i + 2]!; dst[i + 3] = 1;
          continue;
        }
        const nx = x * inv + ox, ny = y * inv + oy;
        const dh = ctx.noise.fbm(nx, ny, 2) * hueMax * 1.6;
        const dc = 1 + ctx.noise.fbm(nx + 57.3, ny + 91.7, 2) * p.amount * 0.8;
        px[0] = src[i]!; px[1] = src[i + 1]!; px[2] = src[i + 2]!;
        const lab = linearToOklab(px);
        const cs = Math.cos(dh), sn = Math.sin(dh);
        const k = dc < 0 ? 0 : dc;
        labToGamut(lab[0], (lab[1] * cs - lab[2] * sn) * k, (lab[1] * sn + lab[2] * cs) * k, dst, i);
        dst[i + 3] = 1;
      }
    }
  },
};
