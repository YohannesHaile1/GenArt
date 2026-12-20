import type { OperationSpec } from "../../registry";
import { sampleBilinearData } from "../../filters";

export const warp: OperationSpec<{ scale: number; strength: number; octaves: number }> = {
  name: "warp",
  family: "expression",
  summary: "Domain-warp the image with flowing noise displacement.",
  params: {
    scale: { type: "number", default: 25, min: 1, max: 100, desc: "feature size of the displacement field (canvas units)" },
    strength: { type: "number", default: 4, min: 0, max: 20, desc: "maximum displacement (canvas units)" },
    octaves: { type: "int", default: 3, min: 1, max: 5, desc: "noise detail layers" },
  },
  cost: "high",
  mode: "filter",
  run(ctx, p) {
    const { w, h, layer, noise } = ctx;
    const src = ctx.buf.data;
    const inv = 1 / Math.max(ctx.px(p.scale), 1);
    const amp = ctx.px(p.strength);
    const s = new Float32Array(4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const nx = x * inv, ny = y * inv;
        const dx = noise.fbm(nx, ny, p.octaves) * amp;
        const dy = noise.fbm(nx + 37.2, ny + 91.7, p.octaves) * amp;
        sampleBilinearData(src, w, h, x + dx, y + dy, s);
        const o = (y * w + x) * 4;
        layer[o] = s[0] as number; layer[o + 1] = s[1] as number; layer[o + 2] = s[2] as number; layer[o + 3] = 1;
      }
    }
  },
};
