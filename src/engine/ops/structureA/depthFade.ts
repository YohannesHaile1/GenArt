import type { OperationSpec } from "../../registry";
import type { LinearColor } from "../../../shared/color";
import { smooth } from "./util";

export const depthFade: OperationSpec<{ from: number; to: number; color: LinearColor; strength: number }> = {
  name: "depth_fade",
  family: "structure",
  summary: "Aerial perspective: fade existing pixels toward a color and desaturate, increasing downward.",
  params: {
    from: { type: "number", default: 30, min: 0, max: 100, desc: "y (canvas units) where the fade starts" },
    to: { type: "number", default: 90, min: 0, max: 100, desc: "y (canvas units) where the fade reaches full strength" },
    color: { type: "color", default: "#8090b0", desc: "atmosphere color" },
    strength: { type: "number", default: 0.5, min: 0, max: 1, desc: "maximum fade amount" },
  },
  cost: "medium",
  mode: "filter",
  run(ctx, p) {
    const { w, h, layer } = ctx;
    const src = ctx.buf.data;
    const lo = Math.min(p.from, p.to);
    const span = Math.max(5, Math.max(p.from, p.to) - lo);
    const [fr, fg, fb] = p.color;
    for (let y = 0; y < h; y++) {
      const wt = p.strength * smooth(((y + 0.5) / h * 100 - lo) / span);
      const row = y * w * 4;
      for (let x = 0; x < w; x++) {
        const i = row + x * 4;
        const r = src[i] as number, g = src[i + 1] as number, b = src[i + 2] as number;
        const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        const ds = 0.5 * wt;
        const dr = r + (lum - r) * ds, dg = g + (lum - g) * ds, db = b + (lum - b) * ds;
        layer[i] = dr + (fr - dr) * wt;
        layer[i + 1] = dg + (fg - dg) * wt;
        layer[i + 2] = db + (fb - db) * wt;
        layer[i + 3] = 1;
      }
    }
  },
};
