import type { OperationSpec } from "../../registry";
import type { LinearColor } from "../../../shared/color";
import { clamp01, gradientLut, smooth } from "./util";

type Kind = "circle" | "ellipse" | "rect" | "rounded_rect" | "triangle";
const LUT_N = 64;

/** Distance from (px,py) to segment a-b. */
function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const ex = bx - ax, ey = by - ay;
  const t = clamp01(((px - ax) * ex + (py - ay) * ey) / (ex * ex + ey * ey || 1));
  return Math.hypot(px - ax - ex * t, py - ay - ey * t);
}

/** Signed distance (positive inside) in local pixels for a shape with half extents hw, hh. */
function sdf(kind: Kind, x: number, y: number, hw: number, hh: number): number {
  switch (kind) {
    case "circle":
      return Math.min(hw, hh) - Math.hypot(x, y);
    case "ellipse": {
      const k = Math.hypot(x / hw, y / hh);
      if (k < 1e-9) return Math.min(hw, hh);
      const g = Math.hypot(x / (hw * hw), y / (hh * hh)) / k;
      return -(k - 1) / g;
    }
    case "rect": {
      const dx = Math.abs(x) - hw, dy = Math.abs(y) - hh;
      return -(Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0));
    }
    case "rounded_rect": {
      const r = 0.25 * Math.min(hw, hh);
      const dx = Math.abs(x) - (hw - r), dy = Math.abs(y) - (hh - r);
      return -(Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r);
    }
    default: {
      // Isosceles triangle: apex (0,-hh), base corners (+-hw, hh).
      const d = Math.min(segDist(x, y, 0, -hh, hw, hh), segDist(x, y, hw, hh, -hw, hh), segDist(x, y, -hw, hh, 0, -hh));
      const inside = y >= -hh && y <= hh && Math.abs(x) <= (hw * (y + hh)) / (2 * hh);
      return inside ? d : -d;
    }
  }
}

export const shape: OperationSpec<{ kind: Kind; rect: { x: number; y: number; w: number; h: number }; color: LinearColor; softness: number; rotation: number; gradient: boolean; gradientTo: LinearColor }> = {
  name: "shape",
  family: "structure",
  summary: "Anti-aliased circle, ellipse, rect, rounded rect or triangle with optional rotation and vertical gradient.",
  params: {
    kind: { type: "enum", default: "circle", enum: ["circle", "ellipse", "rect", "rounded_rect", "triangle"], desc: "shape kind" },
    rect: { type: "rect", default: { x: 40, y: 40, w: 20, h: 20 }, desc: "bounding box in canvas units" },
    color: { type: "color", default: "#ff5fb0", desc: "shape color (gradient start)" },
    softness: { type: "number", default: 1, min: 0, max: 20, desc: "edge softness in canvas units (min anti-aliasing always applied)" },
    rotation: { type: "number", default: 0, min: 0, max: 360, desc: "rotation in degrees around the center" },
    gradient: { type: "bool", default: false, desc: "when true, fade vertically from color to gradientTo" },
    gradientTo: { type: "color", default: "#ffffff", desc: "gradient end color (used when gradient is true)" },
  },
  cost: "low",
  mode: "paint",
  run(ctx, p) {
    const { w, h, layer } = ctx;
    const sx = w / 100, sy = h / 100;
    const hw = (p.rect.w * sx) / 2, hh = (p.rect.h * sy) / 2;
    if (hw <= 0 || hh <= 0) return;
    const cx = p.rect.x * sx + hw, cy = p.rect.y * sy + hh;
    const rad = (p.rotation * Math.PI) / 180;
    const cs = Math.cos(rad), sn = Math.sin(rad);
    const ramp = Math.max(1, ctx.px(p.softness)); // total transition width in px, never below 1
    const reach = Math.hypot(hw, hh) + ramp;
    const lut = gradientLut(p.color, p.gradient ? p.gradientTo : p.color, LUT_N);
    const x0 = Math.max(0, Math.floor(cx - reach)), x1 = Math.min(w - 1, Math.ceil(cx + reach));
    const y0 = Math.max(0, Math.floor(cy - reach)), y1 = Math.min(h - 1, Math.ceil(cy + reach));
    const kind = p.kind;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
        const lx = dx * cs + dy * sn, ly = -dx * sn + dy * cs;
        const s = sdf(kind, lx, ly, hw, hh);
        const t = s / ramp + 0.5;
        if (t <= 0) continue;
        const cov = ramp > 1 ? smooth(t) : clamp01(t);
        const k = Math.round(clamp01((ly + hh) / (2 * hh)) * (LUT_N - 1)) * 3;
        const i = (y * w + x) * 4;
        layer[i] = lut[k] as number;
        layer[i + 1] = lut[k + 1] as number;
        layer[i + 2] = lut[k + 2] as number;
        layer[i + 3] = cov;
      }
    }
  },
};
