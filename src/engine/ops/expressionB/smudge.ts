import type { OperationSpec } from "../../registry";
import { sampleBilinearData } from "../../filters";

export const smudge: OperationSpec<{ length: number; flow: string; direction: number; strength: number }> = {
  name: "smudge",
  family: "expression",
  summary: "Smear colors along a flow field, like dragging wet paint.",
  params: {
    length: { type: "number", default: 3, min: 0.5, max: 15, desc: "smear length (canvas units)" },
    flow: { type: "enum", enum: ["noise", "direction"], default: "noise", desc: "noise = swirling flow, direction = one fixed direction" },
    direction: { type: "number", default: 0, min: 0, max: 360, desc: "smear direction in degrees (flow=direction)" },
    strength: { type: "number", default: 0.6, min: 0, max: 1, desc: "how much of the smear replaces the original" },
  },
  cost: "medium",
  mode: "filter",
  run(ctx, p) {
    const { w, h, layer, noise } = ctx;
    const src = ctx.buf.data;
    const L = ctx.px(p.length);
    const steps = Math.max(3, Math.min(12, Math.ceil(L) + 1));
    const fixed = (p.direction * Math.PI) / 180;
    const useNoise = p.flow === "noise";
    const fs = 1 / Math.max(ctx.px(15), 1);
    const st = p.strength;
    const s = new Float32Array(4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4;
        if (st === 0) {
          layer[o] = src[o] as number; layer[o + 1] = src[o + 1] as number; layer[o + 2] = src[o + 2] as number; layer[o + 3] = 1;
          continue;
        }
        const a = useNoise ? noise.noise(x * fs, y * fs) * Math.PI * 2 : fixed;
        const ca = Math.cos(a), sa = Math.sin(a);
        let r = 0, g = 0, b = 0;
        for (let k = 0; k < steps; k++) {
          const t = (k / (steps - 1) - 0.5) * L;
          sampleBilinearData(src, w, h, x + ca * t, y + sa * t, s);
          r += s[0] as number; g += s[1] as number; b += s[2] as number;
        }
        r /= steps; g /= steps; b /= steps;
        layer[o] = (src[o] as number) + (r - (src[o] as number)) * st;
        layer[o + 1] = (src[o + 1] as number) + (g - (src[o + 1] as number)) * st;
        layer[o + 2] = (src[o + 2] as number) + (b - (src[o + 2] as number)) * st;
        layer[o + 3] = 1;
      }
    }
  },
};
