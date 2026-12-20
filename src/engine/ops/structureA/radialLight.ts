import type { OperationSpec } from "../../registry";
import type { LinearColor } from "../../../shared/color";
import { smooth } from "./util";

export const radialLight: OperationSpec<{ center: { x: number; y: number }; radius: number; color: LinearColor; falloff: number; intensity: number }> = {
  name: "radial_light",
  family: "structure",
  summary: "Soft radial glow of one color: alpha fades smoothly from the center to the radius.",
  params: {
    center: { type: "point", default: { x: 50, y: 30 }, desc: "glow center in canvas units" },
    radius: { type: "number", default: 30, min: 1, max: 150, desc: "glow radius in canvas units" },
    color: { type: "color", default: "#ffd9a0", desc: "glow color" },
    falloff: { type: "number", default: 1.5, min: 0.2, max: 4, desc: "falloff exponent; higher = tighter core" },
    intensity: { type: "number", default: 0.8, min: 0, max: 1, desc: "peak alpha at the center" },
  },
  cost: "low",
  mode: "paint",
  run(ctx, p) {
    const { w, h, layer } = ctx;
    const cx = (p.center.x / 100) * w, cy = (p.center.y / 100) * h;
    const r = Math.max(1, ctx.px(p.radius));
    const inv = 1 / r;
    const [cr, cg, cb] = p.color;
    const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(w - 1, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(h - 1, Math.ceil(cy + r));
    for (let y = y0; y <= y1; y++) {
      const dy = y + 0.5 - cy;
      for (let x = x0; x <= x1; x++) {
        const dx = x + 0.5 - cx;
        const d = Math.sqrt(dx * dx + dy * dy) * inv;
        if (d >= 1) continue;
        const a = p.intensity * Math.pow(smooth(1 - d), p.falloff);
        const i = (y * w + x) * 4;
        layer[i] = cr;
        layer[i + 1] = cg;
        layer[i + 2] = cb;
        layer[i + 3] = a;
      }
    }
  },
};
