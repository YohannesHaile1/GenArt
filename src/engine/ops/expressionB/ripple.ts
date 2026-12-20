import type { OperationSpec } from "../../registry";
import { sampleBilinearData } from "../../filters";

export const ripple: OperationSpec<{ wavelength: number; amplitude: number; angle: number }> = {
  name: "ripple",
  family: "expression",
  summary: "Wavy sinusoidal displacement, like seen through water.",
  params: {
    wavelength: { type: "number", default: 8, min: 1, max: 50, desc: "distance between waves (canvas units)" },
    amplitude: { type: "number", default: 1.5, min: 0, max: 10, desc: "wave displacement (canvas units)" },
    angle: { type: "number", default: 0, min: 0, max: 360, desc: "direction the waves travel, degrees" },
  },
  cost: "medium",
  mode: "filter",
  run(ctx, p) {
    const { w, h, layer } = ctx;
    const src = ctx.buf.data;
    const k = (2 * Math.PI) / Math.max(ctx.px(p.wavelength), 0.5);
    const amp = ctx.px(p.amplitude);
    const a = (p.angle * Math.PI) / 180;
    const dx = Math.cos(a), dy = Math.sin(a);
    const s = new Float32Array(4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4;
        const off = amp * Math.sin((x * dx + y * dy) * k);
        sampleBilinearData(src, w, h, x - dy * off, y + dx * off, s);
        layer[o] = s[0] as number; layer[o + 1] = s[1] as number; layer[o + 2] = s[2] as number; layer[o + 3] = 1;
      }
    }
  },
};
