import type { OperationSpec } from "../../registry";
import type { LinearColor } from "../../../shared/color";
import { clamp01 } from "./util";

function hash2(x: number, y: number, seed: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export const noiseTexture: OperationSpec<{ kind: string; scale: number; contrast: number; color: LinearColor; mono: boolean }> = {
  name: "noise_texture",
  family: "expression",
  summary: "Overlay fbm, ridged or cellular grain; alpha comes from the noise.",
  params: {
    kind: { type: "enum", default: "fbm", enum: ["fbm", "ridged", "cellular"], desc: "noise style" },
    scale: { type: "number", default: 8, min: 0.5, max: 100, desc: "feature size in canvas units" },
    contrast: { type: "number", default: 0.5, min: 0, max: 1, desc: "how sharply noise maps to alpha" },
    color: { type: "color", default: "#ffffff", desc: "grain color" },
    mono: { type: "bool", default: true, desc: "false tints the grain with palette colors" },
  },
  cost: "medium",
  mode: "paint",
  run(ctx, p) {
    const { w, h, layer } = ctx;
    const size = Math.max(1, ctx.px(p.scale));
    const inv = 1 / size;
    const ox = ctx.rng.range(0, 500), oy = ctx.rng.range(0, 500);
    const seed = ctx.rng.int(1, 1 << 30);
    const k = 1 + p.contrast * 5;
    const pal = ctx.palette;
    const tint = !p.mono && pal.length > 0;
    const [cr, cg, cb] = p.color;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const nx = x * inv + ox, ny = y * inv + oy;
        let n: number;
        if (p.kind === "ridged") {
          n = 1 - Math.abs(ctx.noise.fbm(nx, ny, 4)) * 2;
          n = n * n;
        } else if (p.kind === "cellular") {
          const cx = Math.floor(nx), cy = Math.floor(ny);
          let d = 4;
          for (let j = -1; j <= 1; j++) {
            for (let m = -1; m <= 1; m++) {
              const gx = cx + m, gy = cy + j;
              const dx = gx + hash2(gx, gy, seed) - nx, dy = gy + hash2(gx, gy, seed ^ 0x5bd1) - ny;
              const dd = dx * dx + dy * dy;
              if (dd < d) d = dd;
            }
          }
          n = clamp01(1 - Math.sqrt(d) * 1.2);
        } else {
          n = ctx.noise.fbm(nx, ny, 4) * 0.5 + 0.5;
        }
        const a = clamp01((n - 0.5) * k + 0.5);
        if (tint) {
          const t = ctx.noise.noise(nx * 0.5 + 300, ny * 0.5 + 300) * 0.5 + 0.5;
          const pos = clamp01(t) * (pal.length - 1);
          const i0 = Math.min(pal.length - 1, Math.floor(pos));
          const i1 = Math.min(pal.length - 1, i0 + 1);
          const f = pos - i0;
          const c0 = pal[i0]!, c1 = pal[i1]!;
          layer[i] = c0[0] + (c1[0] - c0[0]) * f; layer[i + 1] = c0[1] + (c1[1] - c0[1]) * f; layer[i + 2] = c0[2] + (c1[2] - c0[2]) * f;
        } else {
          layer[i] = cr; layer[i + 1] = cg; layer[i + 2] = cb;
        }
        layer[i + 3] = a;
      }
    }
  },
};
