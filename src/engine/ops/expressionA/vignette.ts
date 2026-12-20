import type { OperationSpec } from "../../registry";
import type { LinearColor } from "../../../shared/color";
import { smoothstep } from "./util";

export const vignette: OperationSpec<{ strength: number; color: LinearColor; roundness: number }> = {
  name: "vignette",
  family: "expression",
  summary: "Darken or tint the canvas edges.",
  params: {
    strength: { type: "number", default: 0.5, min: 0, max: 1, desc: "edge opacity" },
    color: { type: "color", default: "#000000", desc: "edge color" },
    roundness: { type: "number", default: 0.7, min: 0, max: 1, desc: "0 rectangular, 1 elliptical" },
  },
  cost: "low",
  mode: "paint",
  run(ctx, p) {
    const { w, h, layer } = ctx;
    const [cr, cg, cb] = p.color;
    const hw = w / 2, hh = h / 2;
    const r = p.roundness;
    for (let y = 0; y < h; y++) {
      const dy = (y + 0.5 - hh) / hh;
      for (let x = 0; x < w; x++) {
        const dx = (x + 0.5 - hw) / hw;
        const circ = Math.sqrt(dx * dx + dy * dy) * Math.SQRT1_2;
        const rect = Math.max(Math.abs(dx), Math.abs(dy));
        const d = rect + (circ - rect) * r;
        const i = (y * w + x) * 4;
        layer[i] = cr; layer[i + 1] = cg; layer[i + 2] = cb;
        layer[i + 3] = p.strength * smoothstep(0.3, 1.05, d);
      }
    }
  },
};
