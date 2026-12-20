import type { OperationSpec } from "../../registry";
import type { LinearColor } from "../../../shared/color";
import { smoothstep } from "./util";

const TAU = Math.PI * 2;

export const pattern: OperationSpec<{ kind: string; scale: number; angle: number; color: LinearColor; softness: number }> = {
  name: "pattern",
  family: "expression",
  summary: "Overlay stripes, dots, waves, hex or moire with soft edges.",
  params: {
    kind: { type: "enum", default: "stripes", enum: ["stripes", "dots", "waves", "hex", "moire"], desc: "pattern type" },
    scale: { type: "number", default: 5, min: 0.5, max: 50, desc: "pattern period in canvas units" },
    angle: { type: "number", default: 45, min: 0, max: 360, desc: "rotation in degrees" },
    color: { type: "color", default: "#ffffff", desc: "pattern color" },
    softness: { type: "number", default: 0.5, min: 0, max: 1, desc: "edge softness" },
  },
  cost: "low",
  mode: "paint",
  run(ctx, p) {
    const { w, h, layer } = ctx;
    const period = Math.max(2, ctx.px(p.scale));
    const inv = 1 / period;
    const th = (p.angle * Math.PI) / 180;
    const ca = Math.cos(th), sa = Math.sin(th);
    // Edge half-width in "s" units: at least ~one pixel of anti-aliasing.
    const e = Math.min(0.5, Math.max(p.softness * 0.5, (TAU * 0.5) / period * 0.5, 0.02));
    const c60 = 0.5, s60 = Math.sqrt(3) / 2;
    const [cr, cg, cb] = p.color;
    const kind = p.kind;
    const th2 = th + 0.12;
    const ca2 = Math.cos(th2), sa2 = Math.sin(th2);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const u = (x * ca + y * sa) * inv;
        const v = (-x * sa + y * ca) * inv;
        let s: number;
        if (kind === "dots") {
          const fu = u - Math.floor(u) - 0.5, fv = v - Math.floor(v) - 0.5;
          s = 0.5 + (0.32 - Math.hypot(fu, fv)) * 1.6;
        } else if (kind === "waves") {
          s = 0.5 + 0.5 * Math.sin(TAU * (v + 0.25 * Math.sin(TAU * u * 0.5)));
        } else if (kind === "hex") {
          const a1 = Math.cos(TAU * u);
          const a2 = Math.cos(TAU * (u * c60 + v * s60));
          const a3 = Math.cos(TAU * (u * c60 - v * s60));
          s = (a1 + a2 + a3 + 1.5) / 4.5 + 0.1;
        } else if (kind === "moire") {
          const u2 = (x * ca2 + y * sa2) * inv * 1.04;
          s = 0.5 + 0.25 * (Math.cos(TAU * u) + Math.cos(TAU * u2));
        } else {
          s = 0.5 + 0.5 * Math.sin(TAU * v);
        }
        layer[i] = cr; layer[i + 1] = cg; layer[i + 2] = cb;
        layer[i + 3] = smoothstep(0.5 - e, 0.5 + e, s);
      }
    }
  },
};
