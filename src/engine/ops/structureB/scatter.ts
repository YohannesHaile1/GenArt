import type { OperationSpec } from "../../registry";
import type { Rect } from "../../../shared/types";
import type { LinearColor } from "../../../shared/color";
import { smoothstep } from "../../geom";

interface P {
  count: number;
  area: Rect;
  sizeMin: number;
  sizeMax: number;
  colors: LinearColor[];
  glow: number;
}

export const scatter: OperationSpec<P> = {
  name: "scatter",
  family: "structure",
  summary: "Scatter many soft dots (stars, sparks, pollen, snow) with optional glow halos.",
  params: {
    count: { type: "int", min: 1, max: 2000, default: 200, desc: "number of dots" },
    area: { type: "rect", default: { x: 0, y: 0, w: 100, h: 100 }, desc: "where dots land, canvas units" },
    sizeMin: { type: "number", min: 0.1, max: 10, default: 0.3, desc: "smallest dot radius in canvas units" },
    sizeMax: { type: "number", min: 0.1, max: 20, default: 1, desc: "largest dot radius in canvas units" },
    colors: { type: "colors", minItems: 1, maxItems: 6, default: ["#ffffff"], desc: "dot colors, one picked per dot" },
    glow: { type: "number", min: 0, max: 1, default: 0.3, desc: "soft halo (radius x3, low alpha) around each dot" },
  },
  cost: "low",
  mode: "paint",
  run(ctx, p) {
    const { w, h, layer, rng } = ctx;
    const sx = w / 100, sy = h / 100;
    const lo = Math.min(p.sizeMin, p.sizeMax), hi = Math.max(p.sizeMin, p.sizeMax);
    const colors = p.colors.length ? p.colors : [[1, 1, 1] as LinearColor];
    const haloK = p.glow > 0 ? 3 : 1;
    for (let n = 0; n < p.count; n++) {
      const cx = (p.area.x + rng.next() * p.area.w) * sx;
      const cy = (p.area.y + rng.next() * p.area.h) * sy;
      const r = Math.max(0.75, ctx.px(rng.range(lo, hi)));
      const col = rng.pick(colors);
      const reach = r * haloK + 1;
      const x0 = Math.max(0, Math.floor(cx - reach)), x1 = Math.min(w - 1, Math.ceil(cx + reach));
      const y0 = Math.max(0, Math.floor(cy - reach)), y1 = Math.min(h - 1, Math.ceil(cy + reach));
      const haloR = r * 3;
      for (let y = y0; y <= y1; y++) {
        const dy = y + 0.5 - cy;
        for (let x = x0; x <= x1; x++) {
          const dx = x + 0.5 - cx;
          const d = Math.hypot(dx, dy);
          let a = 1 - smoothstep(r * 0.35, r + 0.5, d);
          if (p.glow > 0 && d < haloR) {
            const q = 1 - d / haloR;
            const halo = p.glow * 0.25 * q * q;
            if (halo > a) a = halo;
          }
          if (a <= 0) continue;
          const i = (y * w + x) * 4;
          if (a > (layer[i + 3] as number)) {
            layer[i] = col[0]; layer[i + 1] = col[1]; layer[i + 2] = col[2]; layer[i + 3] = a;
          }
        }
      }
    }
  },
};
