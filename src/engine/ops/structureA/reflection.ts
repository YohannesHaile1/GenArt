import type { OperationSpec } from "../../registry";
import { clamp01 } from "./util";

export const reflection: OperationSpec<{ waterline: number; ripple: number; fade: number }> = {
  name: "reflection",
  family: "structure",
  summary: "Mirror the scene above a waterline into the water below, rippled and darkened.",
  params: {
    waterline: { type: "number", default: 70, min: 0, max: 100, desc: "waterline y in canvas units" },
    ripple: { type: "number", default: 0.3, min: 0, max: 1, desc: "horizontal ripple distortion" },
    fade: { type: "number", default: 0.6, min: 0, max: 1, desc: "darkening of the reflection with depth" },
  },
  cost: "high",
  mode: "filter",
  run(ctx, p) {
    const { w, h, layer } = ctx;
    const src = ctx.buf.data;
    const wl = (p.waterline / 100) * h;
    const maxOff = ctx.px(3) * p.ripple;
    const water = Math.max(1, h - wl);
    for (let y = 0; y < h; y++) {
      const row = y * w * 4;
      const cov = clamp01(y + 1 - wl); // anti-aliased waterline edge
      if (cov <= 0) {
        for (let i = row; i < row + w * 4; i++) layer[i] = src[i] as number;
        continue;
      }
      const ym = Math.min(h - 1, Math.max(0, Math.floor(2 * wl - (y + 0.5))));
      const dark = 1 - p.fade * (0.3 + 0.7 * clamp01((y + 0.5 - wl) / water));
      const mrow = ym * w * 4;
      for (let x = 0; x < w; x++) {
        const i = row + x * 4;
        const off = maxOff > 0 ? ctx.noise.noise(((x + 0.5) / w) * 100 * 0.08, ((y + 0.5) / h) * 100 * 0.3) * maxOff : 0;
        const fx = Math.min(w - 1, Math.max(0, x + off));
        const x0 = Math.floor(fx), x1 = Math.min(w - 1, x0 + 1), f = fx - x0;
        const a = mrow + x0 * 4, b = mrow + x1 * 4;
        for (let c = 0; c < 3; c++) {
          const r = ((src[a + c] as number) * (1 - f) + (src[b + c] as number) * f) * dark;
          const o = src[i + c] as number;
          layer[i + c] = o + (r - o) * cov;
        }
        layer[i + 3] = 1;
      }
    }
  },
};
