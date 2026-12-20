import type { OperationSpec } from "../../registry";
import type { Point } from "../../../shared/types";
import type { LinearColor } from "../../../shared/color";
import { catmullRom, strokeSegment } from "../../geom";

interface P {
  points: Point[];
  width: number;
  taper: number;
  color: LinearColor;
  softness: number;
  jitter: number;
}

export const strokePath: OperationSpec<P> = {
  name: "stroke_path",
  family: "structure",
  summary: "Soft brush stroke along a smooth path with optional taper and wobble.",
  params: {
    points: { type: "points", minItems: 2, maxItems: 40, default: [{ x: 20, y: 50 }, { x: 80, y: 50 }], desc: "path points in canvas units (0-100)" },
    width: { type: "number", min: 0.2, max: 20, default: 2, desc: "stroke width in canvas units" },
    taper: { type: "number", min: 0, max: 1, default: 0.6, desc: "0 = constant width, 1 = narrows to a point at the end" },
    color: { type: "color", default: "#2b1a3a", desc: "stroke color" },
    softness: { type: "number", min: 0, max: 5, default: 0.6, desc: "edge softness in canvas units" },
    jitter: { type: "number", min: 0, max: 1, default: 0.1, desc: "noise wobble of the path sideways" },
  },
  cost: "medium",
  mode: "paint",
  run(ctx, p) {
    const { w, h, layer } = ctx;
    const sx = w / 100, sy = h / 100;
    const raw = p.points.map((q) => ({ x: q.x * sx, y: q.y * sy }));
    const path = raw.length >= 3 ? catmullRom(raw, 8, false) : raw;
    if (path.length < 2) return;
    // Arc lengths.
    const cum = new Float64Array(path.length);
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1] as Point, b = path[i] as Point;
      cum[i] = (cum[i - 1] as number) + Math.hypot(b.x - a.x, b.y - a.y);
    }
    const total = cum[path.length - 1] as number;
    const widthPx = ctx.px(p.width);
    const aa = Math.max(1, ctx.px(p.softness));
    const color = p.color;
    const step = Math.max(2, total / 600);
    const n = Math.max(1, Math.ceil(total / step));
    const amp = p.jitter * Math.max(widthPx, ctx.px(1)) * 0.5;
    const freq = 1 / Math.max(4, ctx.px(8));

    let seg = 1;
    let px0 = 0, py0 = 0, r0 = 0;
    for (let k = 0; k <= n; k++) {
      const s = total > 0 ? (k / n) * total : 0;
      while (seg < path.length - 1 && (cum[seg] as number) < s) seg++;
      const a = path[seg - 1] as Point, b = path[seg] as Point;
      const segLen = (cum[seg] as number) - (cum[seg - 1] as number);
      const t = segLen > 1e-9 ? Math.min(1, Math.max(0, (s - (cum[seg - 1] as number)) / segLen)) : 0;
      let x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t;
      if (amp > 0 && k > 0 && k < n) {
        const dl = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const off = ctx.noise.noise(s * freq, 0.5) * amp;
        x += (-(b.y - a.y) / dl) * off;
        y += ((b.x - a.x) / dl) * off;
      }
      const r = Math.max(0.05, (widthPx / 2) * (1 - p.taper * (total > 0 ? s / total : 0)));
      if (k > 0) strokeSegment(layer, w, h, px0, py0, x, y, r0, r, aa, color, color);
      px0 = x; py0 = y; r0 = r;
    }
  },
};
