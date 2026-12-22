import type { OperationSpec } from "../../registry";
import type { Point } from "../../../shared/types";
import type { LinearColor } from "../../../shared/color";
import { mixOklab } from "../../../shared/color";
import { strokeSegment } from "../../geom";

interface P {
  origins: Point[];
  direction: number;
  generations: number;
  branchiness: number;
  thickness: number;
  color: LinearColor;
  tipColor: LinearColor[];
}

interface Branch { x: number; y: number; ang: number; gen: number }

const MAX_SEGMENTS = 2000;
const SUBSEGS = 4;

export const organicGrowth: OperationSpec<P> = {
  name: "organic_growth",
  family: "structure",
  summary: "Recursively branching growth (trees, roots, coral, lightning) with tapering soft strokes.",
  params: {
    origins: { type: "points", minItems: 1, maxItems: 8, default: [{ x: 50, y: 100 }], desc: "where growth starts, canvas units" },
    direction: { type: "number", min: 0, max: 360, default: 270, desc: "growth direction in degrees; 270 = up, 0 = right, 90 = down" },
    generations: { type: "int", min: 1, max: 7, default: 5, desc: "branching depth" },
    branchiness: { type: "number", min: 0, max: 1, default: 0.5, desc: "how often branches split" },
    thickness: { type: "number", min: 0.2, max: 8, default: 2, desc: "trunk thickness in canvas units; thins each generation" },
    color: { type: "color", default: "#3b1f4a", desc: "branch color" },
    tipColor: { type: "colors", minItems: 0, maxItems: 1, default: [], desc: "[] for none, or [\"#hex\"] so tips glow toward this color" },
  },
  cost: "high",
  mode: "paint",
  run(ctx, p) {
    const { w, h, layer, rng } = ctx;
    const sx = w / 100, sy = h / 100;
    const baseLen = ctx.px(18);
    const thick = ctx.px(p.thickness) / 2;
    const radiusAt = (gen: number): number => Math.max(0.45, thick * Math.pow(0.7, gen));
    const gens = p.generations;
    const tip = p.tipColor[0];
    const colorAt = (gen: number, f: number): LinearColor => {
      if (!tip) return p.color;
      const t = Math.min(1, (gen + f) / gens);
      return mixOklab(p.color, tip, t * t);
    };
    const aa = Math.max(1, ctx.px(0.3));
    const dir = (p.direction * Math.PI) / 180;

    const queue: Branch[] = [];
    for (const o of p.origins) queue.push({ x: o.x * sx, y: o.y * sy, ang: dir + rng.range(-0.15, 0.15), gen: 0 });
    let segs = 0;
    for (let qi = 0; qi < queue.length && segs < MAX_SEGMENTS; qi++) {
      const br = queue[qi] as Branch;
      const len = baseLen * Math.pow(0.72, br.gen) * rng.range(0.8, 1.2);
      const stepLen = len / SUBSEGS;
      let x = br.x, y = br.y, ang = br.ang;
      const r0 = radiusAt(br.gen), r1 = radiusAt(br.gen + 1);
      for (let s = 0; s < SUBSEGS && segs < MAX_SEGMENTS; s++) {
        ang += rng.range(-0.22, 0.22);
        const nx = x + Math.cos(ang) * stepLen, ny = y + Math.sin(ang) * stepLen;
        const f0 = s / SUBSEGS, f1 = (s + 1) / SUBSEGS;
        strokeSegment(layer, w, h, x, y, nx, ny, r0 + (r1 - r0) * f0, r0 + (r1 - r0) * f1, aa, colorAt(br.gen, f0), colorAt(br.gen, f1));
        segs++;
        x = nx; y = ny;
      }
      if (br.gen + 1 >= gens) continue;
      const b = p.branchiness;
      queue.push({ x, y, ang: ang + rng.range(-0.2, 0.2), gen: br.gen + 1 });
      if (rng.next() < 0.35 + 0.65 * b) {
        const side = rng.next() < 0.5 ? -1 : 1;
        queue.push({ x, y, ang: ang + side * rng.range(0.3, 0.85), gen: br.gen + 1 });
      }
      if (b > 0.6 && rng.next() < (b - 0.6) * 2) {
        queue.push({ x, y, ang: ang + (rng.next() < 0.5 ? -1 : 1) * rng.range(0.5, 1.1), gen: br.gen + 1 });
      }
    }
  },
};
