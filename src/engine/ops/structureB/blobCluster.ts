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
  merge: number;
}

const kernel = (q: number): number => { const v = 1 - q * q; return v > 0 ? v * v : 0; };

export const blobCluster: OperationSpec<P> = {
  name: "blob_cluster",
  family: "structure",
  summary: "Soft metaball blobs that merge into organic clusters (clouds, bushes, pebbles, cells).",
  params: {
    count: { type: "int", min: 1, max: 24, default: 6, desc: "number of blobs" },
    area: { type: "rect", default: { x: 20, y: 40, w: 60, h: 40 }, desc: "region where blob centres land, canvas units" },
    sizeMin: { type: "number", min: 1, max: 40, default: 4, desc: "smallest blob radius in canvas units" },
    sizeMax: { type: "number", min: 1, max: 60, default: 12, desc: "largest blob radius in canvas units" },
    colors: { type: "colors", minItems: 1, maxItems: 6, default: ["#ff5fb0"], desc: "blob colors, one picked per blob" },
    merge: { type: "number", min: 0, max: 1, default: 0.6, desc: "how strongly neighbouring blobs fuse together" },
  },
  cost: "medium",
  mode: "paint",
  run(ctx, p) {
    const { w, h, layer, rng } = ctx;
    const sx = w / 100, sy = h / 100;
    const lo = Math.min(p.sizeMin, p.sizeMax), hi = Math.max(p.sizeMin, p.sizeMax);
    const colors = p.colors.length ? p.colors : [[1, 1, 1] as LinearColor];
    const field = ctx.temp(0);
    const rgb = ctx.temp(1);
    field.fill(0, 0, w * h);
    rgb.fill(0, 0, w * h * 4);

    // Hard bound: nothing is painted beyond the area expanded by sizeMax.
    const bx0 = (p.area.x - hi) * sx, bx1 = (p.area.x + p.area.w + hi) * sx;
    const by0 = (p.area.y - hi) * sy, by1 = (p.area.y + p.area.h + hi) * sy;
    const ux0 = Math.max(0, Math.floor(bx0)), ux1 = Math.min(w - 1, Math.ceil(bx1));
    const uy0 = Math.max(0, Math.floor(by0)), uy1 = Math.min(h - 1, Math.ceil(by1));

    const growth = 1 + p.merge;
    const tLo = kernel(1 / growth);
    const tHi = kernel(0.7 / growth);

    for (let n = 0; n < p.count; n++) {
      const cx = (p.area.x + rng.next() * p.area.w) * sx;
      const cy = (p.area.y + rng.next() * p.area.h) * sy;
      const r = ctx.px(rng.range(lo, hi));
      const col = rng.pick(colors);
      const R = r * growth;
      const x0 = Math.max(ux0, Math.floor(cx - R)), x1 = Math.min(ux1, Math.ceil(cx + R));
      const y0 = Math.max(uy0, Math.floor(cy - R)), y1 = Math.min(uy1, Math.ceil(cy + R));
      const invR = 1 / R;
      for (let y = y0; y <= y1; y++) {
        const dy = y + 0.5 - cy;
        for (let x = x0; x <= x1; x++) {
          const dx = x + 0.5 - cx;
          const wgt = kernel(Math.hypot(dx, dy) * invR);
          if (wgt <= 0) continue;
          const k = y * w + x;
          field[k] = (field[k] as number) + wgt;
          const i = k * 4;
          rgb[i] = (rgb[i] as number) + wgt * col[0];
          rgb[i + 1] = (rgb[i + 1] as number) + wgt * col[1];
          rgb[i + 2] = (rgb[i + 2] as number) + wgt * col[2];
        }
      }
    }
    for (let y = uy0; y <= uy1; y++) {
      if (y + 0.5 < by0 || y + 0.5 > by1) continue;
      for (let x = ux0; x <= ux1; x++) {
        if (x + 0.5 < bx0 || x + 0.5 > bx1) continue;
        const k = y * w + x;
        const f = field[k] as number;
        if (f <= 0) continue;
        const a = smoothstep(tLo, tHi, f);
        if (a <= 0) continue;
        const i = k * 4;
        layer[i] = Math.min(1, (rgb[i] as number) / f);
        layer[i + 1] = Math.min(1, (rgb[i + 1] as number) / f);
        layer[i + 2] = Math.min(1, (rgb[i + 2] as number) / f);
        layer[i + 3] = a;
      }
    }
  },
};
