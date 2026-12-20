import type { OperationSpec } from "../../registry";
import { sampleBilinearData } from "../../filters";

export const swirl: OperationSpec<{ center: { x: number; y: number }; radius: number; angle: number }> = {
  name: "swirl",
  family: "expression",
  summary: "Twist the image around a point, fading out to the radius.",
  params: {
    center: { type: "point", default: { x: 50, y: 50 }, desc: "swirl center (canvas units)" },
    radius: { type: "number", default: 30, min: 1, max: 100, desc: "affected radius (canvas units)" },
    angle: { type: "number", default: 120, min: -720, max: 720, desc: "twist at the center in degrees" },
  },
  cost: "medium",
  mode: "filter",
  run(ctx, p) {
    const { w, h, layer } = ctx;
    const src = ctx.buf.data;
    const cx = ctx.px(p.center.x), cy = ctx.px(p.center.y);
    const R = ctx.px(p.radius);
    const maxA = (p.angle * Math.PI) / 180;
    const s = new Float32Array(4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4;
        const dx = x - cx, dy = y - cy;
        const d = Math.hypot(dx, dy);
        if (d >= R || maxA === 0) {
          layer[o] = src[o] as number; layer[o + 1] = src[o + 1] as number; layer[o + 2] = src[o + 2] as number; layer[o + 3] = 1;
          continue;
        }
        const t = 1 - d / R;
        const a = maxA * t * t * (3 - 2 * t);
        const c = Math.cos(a), sn = Math.sin(a);
        sampleBilinearData(src, w, h, cx + dx * c - dy * sn, cy + dx * sn + dy * c, s);
        layer[o] = s[0] as number; layer[o + 1] = s[1] as number; layer[o + 2] = s[2] as number; layer[o + 3] = 1;
      }
    }
  },
};
