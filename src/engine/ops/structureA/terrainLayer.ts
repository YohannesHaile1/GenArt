import type { OperationSpec } from "../../registry";
import type { LinearColor } from "../../../shared/color";
import { clamp01, gradientLut, smooth } from "./util";

const LUT_N = 128;

export const terrainLayer: OperationSpec<{ baseline: number; amplitude: number; roughness: number; colorTop: LinearColor; colorBottom: LinearColor; edgeSoftness: number }> = {
  name: "terrain_layer",
  family: "structure",
  summary: "Noise-ridged hill silhouette filled downward with a vertical gradient and soft edge.",
  params: {
    baseline: { type: "number", default: 70, min: 0, max: 100, desc: "mean ridge height as % of canvas height from the top" },
    amplitude: { type: "number", default: 12, min: 0, max: 60, desc: "ridge height variation in canvas units" },
    roughness: { type: "number", default: 0.5, min: 0, max: 1, desc: "ridge detail: more octaves and higher frequency" },
    colorTop: { type: "color", default: "#1a2a6c", desc: "color at the ridge" },
    colorBottom: { type: "color", default: "#0b1030", desc: "color at the canvas bottom" },
    edgeSoftness: { type: "number", default: 1.2, min: 0, max: 10, desc: "edge softness in canvas units (always at least a little anti-aliased)" },
  },
  cost: "medium",
  mode: "paint",
  run(ctx, p) {
    const { w, h, layer } = ctx;
    const octaves = 2 + Math.round(p.roughness * 4);
    const freq = 0.025 + 0.05 * p.roughness;
    const base = (p.baseline / 100) * h;
    const amp = (p.amplitude / 100) * h;
    const soft = Math.max(1, ctx.px(p.edgeSoftness));
    const lut = gradientLut(p.colorTop, p.colorBottom, LUT_N);
    for (let x = 0; x < w; x++) {
      const nx = ((x + 0.5) / w) * 100 * freq;
      const ridge = base + amp * ctx.noise.fbm(nx, 3.7, octaves, 2, 0.5);
      const first = Math.max(0, Math.floor(ridge - soft));
      const denom = Math.max(1, h - ridge);
      for (let y = first; y < h; y++) {
        const cov = soft <= 1 ? clamp01(y + 0.5 - ridge + 0.5) : smooth((y + 0.5 - ridge) / soft + 0.5);
        if (cov <= 0) continue;
        const k = Math.round(clamp01((y + 0.5 - ridge) / denom) * (LUT_N - 1)) * 3;
        const i = (y * w + x) * 4;
        layer[i] = lut[k] as number;
        layer[i + 1] = lut[k + 1] as number;
        layer[i + 2] = lut[k + 2] as number;
        layer[i + 3] = cov;
      }
    }
  },
};
