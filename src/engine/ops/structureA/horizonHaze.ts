import type { OperationSpec } from "../../registry";
import type { LinearColor } from "../../../shared/color";

export const horizonHaze: OperationSpec<{ y: number; height: number; color: LinearColor; density: number }> = {
  name: "horizon_haze",
  family: "structure",
  summary: "Soft horizontal atmospheric haze band centered on a y position.",
  params: {
    y: { type: "number", default: 65, min: 0, max: 100, desc: "band center y in canvas units" },
    height: { type: "number", default: 15, min: 1, max: 60, desc: "band height in canvas units" },
    color: { type: "color", default: "#c9a7d8", desc: "haze color" },
    density: { type: "number", default: 0.5, min: 0, max: 1, desc: "peak alpha at the band center" },
  },
  cost: "low",
  mode: "paint",
  run(ctx, p) {
    const { w, h, layer } = ctx;
    const cy = (p.y / 100) * h;
    const half = Math.max(1, ((p.height / 100) * h) / 2);
    const [cr, cg, cb] = p.color;
    const y0 = Math.max(0, Math.floor(cy - half)), y1 = Math.min(h - 1, Math.ceil(cy + half));
    for (let y = y0; y <= y1; y++) {
      const d = (y + 0.5 - cy) / half;
      if (d <= -1 || d >= 1) continue;
      // Gaussian-ish, forced to zero at the band edge so there is no visible cutoff.
      const a = p.density * Math.exp(-3 * d * d) * (1 - d * d);
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        layer[i] = cr;
        layer[i + 1] = cg;
        layer[i + 2] = cb;
        layer[i + 3] = a;
      }
    }
  },
};
