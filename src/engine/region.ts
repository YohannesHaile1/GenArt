import type { Point, Rect, Region } from "../shared/types";
import { coerceNumber } from "./params";

export const MAX_POLY_POINTS = 40;

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
const unit = (v: unknown): number | undefined => {
  const n = coerceNumber(v);
  return n === undefined ? undefined : Math.min(100, Math.max(0, n));
};

/**
 * Normalises an untrusted region (numeric strings coerced, coordinates clamped to 0..100,
 * feather clamped to 0..50, polygons truncated to 40 points). Unusable shapes return an error.
 */
export function validateRegion(raw: unknown): { region?: Region; error?: string } {
  if (raw === undefined || raw === null) return { region: { kind: "all" } };
  if (!isObj(raw)) return { error: "invalid region: not an object" };
  if (raw.kind === "all") return { region: { kind: "all" } };
  const f = raw.feather === undefined ? 0 : coerceNumber(raw.feather);
  const feather = f === undefined ? 0 : Math.min(50, Math.max(0, f));
  if (raw.kind === "rect" || raw.kind === "ellipse") {
    const r = raw.rect;
    if (!isObj(r)) return { error: `invalid region: ${raw.kind} needs a rect` };
    const x = unit(r.x), y = unit(r.y), w = unit(r.w), h = unit(r.h);
    if (x === undefined || y === undefined || w === undefined || h === undefined) return { error: `invalid region: ${raw.kind} rect needs numeric x, y, w, h` };
    return { region: { kind: raw.kind, rect: { x, y, w, h }, feather } };
  }
  if (raw.kind === "polygon") {
    if (!Array.isArray(raw.points)) return { error: "invalid region: polygon needs a points array" };
    const points: Point[] = [];
    for (const p of raw.points.slice(0, MAX_POLY_POINTS)) {
      const x = isObj(p) ? unit(p.x) : undefined;
      const y = isObj(p) ? unit(p.y) : undefined;
      if (x !== undefined && y !== undefined) points.push({ x, y });
    }
    if (points.length < 3) return { error: "invalid region: polygon needs at least 3 valid points" };
    return { region: { kind: "polygon", points, feather } };
  }
  return { error: `invalid region: unknown kind "${String(raw.kind)}"` };
}

/**
 * Feather definition (all region kinds): the total width of the edge transition, in canvas units
 * measured along the width, centred on the geometric edge (coverage 0.5 at the edge).
 */

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (t: number): number => { const c = clamp01(t); return c * c * (3 - 2 * c); };

/**
 * Writes region coverage (0..1) into out (length w*h). temp is a w*h Float32Array used for feathering.
 * Edges are always anti-aliased; feather (canvas units, along the width) widens them into soft falloffs.
 */
export function buildMask(region: Region | undefined, w: number, h: number, out: Float32Array, temp: Float32Array): void {
  const n = w * h;
  if (!region || region.kind === "all") {
    out.fill(1, 0, n);
    return;
  }
  const feather = Math.max(0, Math.min(50, finite(region.feather))) * (w / 100);
  switch (region.kind) {
    case "rect":
      sdfMask(out, w, h, rectSdf(region.rect, w, h), feather);
      return;
    case "ellipse":
      sdfMask(out, w, h, ellipseSdf(region.rect, w, h), feather);
      return;
    case "polygon":
      polygonMask(region.points, w, h, out);
      if (feather > 0.5) blur(out, temp, w, h, feather / 4);
      return;
    default:
      out.fill(0, 0, n);
  }
}

function finite(v: number | undefined): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

type Sdf = ((x: number, y: number) => number) | null;

/** Signed distance in pixels, positive inside. */
function rectSdf(r: Rect, w: number, h: number): Sdf {
  const sx = w / 100, sy = h / 100;
  const hw = (finite(r.w) * sx) / 2, hh = (finite(r.h) * sy) / 2;
  if (hw <= 0 || hh <= 0) return null;
  const cx = finite(r.x) * sx + hw, cy = finite(r.y) * sy + hh;
  return (px, py) => {
    const dx = Math.abs(px - cx) - hw;
    const dy = Math.abs(py - cy) - hh;
    const outside = Math.hypot(Math.max(dx, 0), Math.max(dy, 0));
    const inside = Math.min(Math.max(dx, dy), 0);
    return -(outside + inside);
  };
}

function ellipseSdf(r: Rect, w: number, h: number): Sdf {
  const sx = w / 100, sy = h / 100;
  const rx = (finite(r.w) * sx) / 2, ry = (finite(r.h) * sy) / 2;
  if (rx <= 0 || ry <= 0) return null;
  const cx = finite(r.x) * sx + rx, cy = finite(r.y) * sy + ry;
  return (px, py) => {
    const dx = px - cx, dy = py - cy;
    const k = Math.hypot(dx / rx, dy / ry);
    if (k < 1e-9) return Math.min(rx, ry);
    // First-order distance estimate: (k - 1) / |grad k|.
    const g = Math.hypot(dx / (rx * rx), dy / (ry * ry)) / k;
    return -(k - 1) / g;
  };
}

function sdfMask(out: Float32Array, w: number, h: number, sdf: Sdf, feather: number): void {
  if (!sdf) {
    out.fill(0, 0, w * h);
    return;
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const s = sdf(x + 0.5, y + 0.5);
      // Without feather a 1px linear ramp gives exact area coverage on axis-aligned edges.
      out[y * w + x] = feather > 1 ? smooth(s / feather + 0.5) : clamp01(s + 0.5);
    }
  }
}

/** Scanline fill: 4 vertical sub-samples per row, exact horizontal span coverage, even-odd rule. */
function polygonMask(points: Point[], w: number, h: number, out: Float32Array): void {
  out.fill(0, 0, w * h);
  if (points.length < 3) return;
  const sx = w / 100, sy = h / 100;
  const xs = points.map((p) => finite(p.x) * sx);
  const ys = points.map((p) => finite(p.y) * sy);
  const SUB = 4;
  const hits: number[] = [];
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let k = 0; k < SUB; k++) {
      const sy0 = y + (k + 0.5) / SUB;
      hits.length = 0;
      for (let i = 0; i < xs.length; i++) {
        const j = (i + 1) % xs.length;
        const y0 = ys[i] as number, y1 = ys[j] as number;
        if ((y0 <= sy0 && y1 > sy0) || (y1 <= sy0 && y0 > sy0)) {
          const t = (sy0 - y0) / (y1 - y0);
          hits.push((xs[i] as number) + t * ((xs[j] as number) - (xs[i] as number)));
        }
      }
      hits.sort((a, b) => a - b);
      for (let q = 0; q + 1 < hits.length; q += 2) {
        const a = Math.max(0, hits[q] as number);
        const b = Math.min(w, hits[q + 1] as number);
        if (b <= a) continue;
        const ia = Math.floor(a), ib = Math.min(w - 1, Math.floor(b));
        for (let x = ia; x <= ib; x++) {
          const cov = Math.min(b, x + 1) - Math.max(a, x);
          if (cov > 0) out[row + x] = (out[row + x] as number) + cov / SUB;
        }
      }
    }
  }
  for (let i = 0; i < w * h; i++) if ((out[i] as number) > 1) out[i] = 1;
}

/** Two separable box blurs (approximates a Gaussian); radius per pass in pixels, edge-clamped. Two passes of radius r give a transition about 4r wide. */
function blur(data: Float32Array, temp: Float32Array, w: number, h: number, radius: number): void {
  const r = Math.max(1, Math.round(radius));
  for (let pass = 0; pass < 2; pass++) {
    boxPass(data, temp, w, h, r, true);
    boxPass(temp, data, w, h, r, false);
  }
}

function boxPass(src: Float32Array, dst: Float32Array, w: number, h: number, r: number, horizontal: boolean): void {
  const len = horizontal ? w : h;
  const lines = horizontal ? h : w;
  const stride = horizontal ? 1 : w;
  const inv = 1 / (2 * r + 1);
  for (let l = 0; l < lines; l++) {
    const base = horizontal ? l * w : l;
    const at = (i: number): number => src[base + (i < 0 ? 0 : i >= len ? len - 1 : i) * stride] as number;
    let acc = 0;
    for (let i = -r; i <= r; i++) acc += at(i);
    for (let i = 0; i < len; i++) {
      dst[base + i * stride] = acc * inv;
      acc += at(i + r + 1) - at(i - r);
    }
  }
}
