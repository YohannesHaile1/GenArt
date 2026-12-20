import type { OperationSpec } from "../../registry";
import type { Point } from "../../../shared/types";
import type { LinearColor } from "../../../shared/color";
import { mixOklab } from "../../../shared/color";
import { boxBlur, catmullRom, fillPolygonCoverage } from "../../geom";

interface P {
  points: Point[];
  smooth: boolean;
  color: LinearColor;
  shadeColor: LinearColor[];
  lightAngle: number;
  rim: number;
  softness: number;
}

const LUT_N = 64;

export const freeform: OperationSpec<P> = {
  name: "freeform",
  family: "structure",
  summary: "Soft-edged filled shape from 3-40 points, optionally smoothed, with directional shading and rim light.",
  params: {
    points: {
      type: "points", minItems: 3, maxItems: 40,
      default: [{ x: 50, y: 40 }, { x: 60, y: 50 }, { x: 50, y: 60 }, { x: 40, y: 50 }],
      desc: "outline vertices in canvas units (0-100)",
    },
    smooth: { type: "bool", default: true, desc: "true: closed Catmull-Rom curve through the points; false: straight edges" },
    color: { type: "color", default: "#2b1a3a", desc: "base (lit side) color" },
    shadeColor: { type: "colors", minItems: 0, maxItems: 1, default: [], desc: "[] for flat color, or [\"#hex\"] to shade toward it away from the light" },
    lightAngle: { type: "number", min: 0, max: 360, default: 315, desc: "direction the light comes from, degrees; 315 = top-left, 45 = bottom-right" },
    rim: { type: "number", min: 0, max: 1, default: 0, desc: "rim light strength along the lit edge" },
    softness: { type: "number", min: 0, max: 10, default: 0.8, desc: "edge softness in canvas units (min 0.5 px anti-aliasing)" },
  },
  cost: "medium",
  mode: "paint",
  run(ctx, p) {
    const { w, h, layer } = ctx;
    const sx = w / 100, sy = h / 100;
    const src = p.smooth ? catmullRom(p.points, 6) : p.points;
    const poly = src.map((q) => ({ x: q.x * sx, y: q.y * sy }));
    const cov = ctx.temp(0);
    const tmp = ctx.temp(1);
    fillPolygonCoverage(poly, w, h, cov);
    const softPx = ctx.px(p.softness);
    if (softPx >= 2) boxBlur(cov, tmp, w, h, softPx / 4);

    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const q of poly) {
      if (q.x < minX) minX = q.x;
      if (q.x > maxX) maxX = q.x;
      if (q.y < minY) minY = q.y;
      if (q.y > maxY) maxY = q.y;
    }
    const th = (p.lightAngle * Math.PI) / 180;
    const lx = -Math.cos(th), ly = Math.sin(th); // screen-space direction toward the light
    const proj = (x: number, y: number): number => x * lx + y * ly;
    const pa = Math.min(proj(minX, minY), proj(minX, maxY), proj(maxX, minY), proj(maxX, maxY));
    const pb = Math.max(proj(minX, minY), proj(minX, maxY), proj(maxX, minY), proj(maxX, maxY));
    const span = pb - pa;

    const shade = p.shadeColor[0];
    let lut: LinearColor[] | null = null;
    if (shade) {
      lut = [];
      for (let i = 0; i < LUT_N; i++) lut.push(mixOklab(p.color, shade, i / (LUT_N - 1)));
    }

    const rimK = p.rim;
    let blur: Float32Array | null = null;
    if (rimK > 0) {
      blur = ctx.temp(2);
      blur.set(cov.subarray(0, w * h));
      boxBlur(blur, tmp, w, h, Math.max(1, ctx.px(1.5) / 4));
    }

    const [cr, cg, cb] = p.color;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const k = y * w + x;
        const a = cov[k] as number;
        if (a <= 0) continue;
        let r = cr, g = cg, b = cb;
        if (lut) {
          const t = span > 1e-6 ? 1 - (proj(x + 0.5, y + 0.5) - pa) / span : 0;
          const c = lut[Math.min(LUT_N - 1, Math.max(0, Math.round(t * (LUT_N - 1))))] as LinearColor;
          r = c[0]; g = c[1]; b = c[2];
        }
        if (blur) {
          const xl = x > 0 ? x - 1 : x, xr = x < w - 1 ? x + 1 : x, yu = y > 0 ? y - 1 : y, yd = y < h - 1 ? y + 1 : y;
          const gx = (blur[y * w + xr] as number) - (blur[y * w + xl] as number);
          const gy = (blur[yd * w + x] as number) - (blur[yu * w + x] as number);
          const gl = Math.hypot(gx, gy);
          if (gl > 1e-6) {
            const lit = (-gx / gl) * lx + (-gy / gl) * ly; // outward normal . toward light
            if (lit > 0) {
              const band = Math.min(1, a * (1 - (blur[k] as number)) * 2.5);
              const m = Math.min(1, rimK * lit * band);
              r += (1 - r) * 0.65 * m; g += (1 - g) * 0.65 * m; b += (1 - b) * 0.65 * m;
            }
          }
        }
        const i = k * 4;
        layer[i] = r; layer[i + 1] = g; layer[i + 2] = b; layer[i + 3] = a;
      }
    }
  },
};
