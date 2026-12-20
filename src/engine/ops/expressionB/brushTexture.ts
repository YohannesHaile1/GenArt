import type { OperationSpec } from "../../registry";

export const brushTexture: OperationSpec<{ strokeLength: number; density: number; angleJitter: number; angle: number }> = {
  name: "brush_texture",
  family: "expression",
  summary: "Re-paint the region with short soft strokes colored from what is underneath.",
  params: {
    strokeLength: { type: "number", default: 2, min: 0.5, max: 10, desc: "stroke length (canvas units)" },
    density: { type: "number", default: 0.5, min: 0, max: 1, desc: "how much of the region the strokes cover" },
    angleJitter: { type: "number", default: 25, min: 0, max: 180, desc: "random angle variation in degrees" },
    angle: { type: "number", default: 45, min: 0, max: 360, desc: "base stroke angle in degrees" },
  },
  cost: "high",
  mode: "paint",
  run(ctx, p) {
    const { w, h, layer, rng } = ctx;
    const src = ctx.buf.data;
    const len = Math.max(ctx.px(p.strokeLength), 1.5);
    const rw = Math.max(len * 0.18, 0.75); // stroke half-width
    const hl = Math.max(len / 2 - rw, 0); // half-length of the core segment
    const count = Math.round((p.density * 2.2 * w * h) / (len * rw * 2));
    const base = (p.angle * Math.PI) / 180;
    const jit = (p.angleJitter * Math.PI) / 180;
    const reach = len / 2 + 1;

    for (let n = 0; n < count; n++) {
      const cx = rng.next() * w, cy = rng.next() * h;
      const a = base + (rng.next() * 2 - 1) * jit;
      const ca = Math.cos(a), sa = Math.sin(a);
      const sx = Math.min(w - 1, Math.max(0, Math.round(cx))), sy = Math.min(h - 1, Math.max(0, Math.round(cy)));
      const si = (sy * w + sx) * 4;
      const r = src[si] as number, g = src[si + 1] as number, b = src[si + 2] as number;
      const x0 = Math.max(0, Math.floor(cx - reach)), x1 = Math.min(w - 1, Math.ceil(cx + reach));
      const y0 = Math.max(0, Math.floor(cy - reach)), y1 = Math.min(h - 1, Math.ceil(cy + reach));
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const dx = x - cx, dy = y - cy;
          const along = dx * ca + dy * sa;
          const across = dx * -sa + dy * ca;
          const ex = Math.max(Math.abs(along) - hl, 0);
          const d = Math.sqrt(ex * ex + across * across);
          let cov = rw + 0.5 - d;
          if (cov <= 0) continue;
          if (cov > 1) cov = 1;
          cov *= 0.92;
          const o = (y * w + x) * 4;
          const la = layer[o + 3] as number;
          const oa = cov + la * (1 - cov);
          const kd = (la * (1 - cov)) / oa;
          const ks = cov / oa;
          layer[o] = ks * r + kd * (layer[o] as number);
          layer[o + 1] = ks * g + kd * (layer[o + 1] as number);
          layer[o + 2] = ks * b + kd * (layer[o + 2] as number);
          layer[o + 3] = oa;
        }
      }
    }
  },
};
