import type { Point } from "../shared/types";

export const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
export const smoothstep = (e0: number, e1: number, x: number): number => {
  if (e1 <= e0) return x < e0 ? 0 : 1;
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};

/**
 * Uniform Catmull-Rom spline through the points.
 * closed: n * samplesPerSeg points (every original vertex is emitted at the start of its segment).
 * open: (n - 1) * samplesPerSeg + 1 points, end points duplicated as phantom neighbours.
 */
export function catmullRom(points: readonly Point[], samplesPerSeg: number, closed = true): Point[] {
  const n = points.length;
  const s = Math.max(1, Math.floor(samplesPerSeg));
  if (n < 2) return points.map((p) => ({ x: p.x, y: p.y }));
  const out: Point[] = [];
  const segs = closed ? n : n - 1;
  const at = (i: number): Point => {
    if (closed) return points[((i % n) + n) % n] as Point;
    return points[i < 0 ? 0 : i >= n ? n - 1 : i] as Point;
  };
  for (let i = 0; i < segs; i++) {
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
    for (let k = 0; k < s; k++) {
      const t = k / s, t2 = t * t, t3 = t2 * t;
      out.push({
        x: 0.5 * (2 * p1.x + (p2.x - p0.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (3 * p1.x - p0.x - 3 * p2.x + p3.x) * t3),
        y: 0.5 * (2 * p1.y + (p2.y - p0.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (3 * p1.y - p0.y - 3 * p2.y + p3.y) * t3),
      });
    }
  }
  if (!closed) {
    const last = points[n - 1] as Point;
    out.push({ x: last.x, y: last.y });
  }
  return out;
}

export function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? clamp01(((px - ax) * dx + (py - ay) * dy) / l2) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

const SUB = 8;

/**
 * Anti-aliased even-odd polygon coverage. points are in pixels; out (length >= w*h) is overwritten with 0..1.
 * 8 vertical sub-scanlines per row with exact horizontal span coverage.
 */
export function fillPolygonCoverage(points: readonly Point[], w: number, h: number, out: Float32Array): void {
  out.fill(0, 0, w * h);
  const n = points.length;
  if (n < 3) return;
  const xs = new Float64Array(n), ys = new Float64Array(n);
  let minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < n; i++) {
    const p = points[i] as Point;
    xs[i] = Number.isFinite(p.x) ? p.x : 0;
    ys[i] = Number.isFinite(p.y) ? p.y : 0;
    if ((ys[i] as number) < minY) minY = ys[i] as number;
    if ((ys[i] as number) > maxY) maxY = ys[i] as number;
  }
  const hits: number[] = [];
  const row0 = Math.max(0, Math.floor(minY)), row1 = Math.min(h - 1, Math.floor(maxY));
  for (let y = row0; y <= row1; y++) {
    const row = y * w;
    for (let k = 0; k < SUB; k++) {
      const sy = y + (k + 0.5) / SUB;
      hits.length = 0;
      for (let i = 0; i < n; i++) {
        const j = i + 1 === n ? 0 : i + 1;
        const y0 = ys[i] as number, y1 = ys[j] as number;
        if ((y0 <= sy && y1 > sy) || (y1 <= sy && y0 > sy)) {
          const x0 = xs[i] as number;
          hits.push(x0 + ((sy - y0) / (y1 - y0)) * ((xs[j] as number) - x0));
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

/** Two separable box passes (Gaussian-ish) on a w*h single-channel buffer; transition is about 4*radius wide. temp must be >= w*h. */
export function boxBlur(data: Float32Array, temp: Float32Array, w: number, h: number, radius: number): void {
  const r = Math.max(1, Math.round(radius));
  for (let pass = 0; pass < 2; pass++) {
    boxPass(data, temp, w, h, r, true);
    boxPass(temp, data, w, h, r, false);
  }
}

/**
 * Draws a round-capped, linearly tapering segment into an RGBA straight-alpha layer using max-coverage compositing.
 * ra/rb are radii in px, aa the edge transition width in px (>= 1 recommended), colours are linear RGB.
 */
export function strokeSegment(
  layer: Float32Array, w: number, h: number,
  ax: number, ay: number, bx: number, by: number,
  ra: number, rb: number, aa: number,
  ca: readonly number[], cb: readonly number[],
): void {
  const pad = Math.max(ra, rb) + aa;
  const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - pad)), x1 = Math.min(w - 1, Math.ceil(Math.max(ax, bx) + pad));
  const y0 = Math.max(0, Math.floor(Math.min(ay, by) - pad)), y1 = Math.min(h - 1, Math.ceil(Math.max(ay, by) + pad));
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  const inv = 1 / aa;
  for (let y = y0; y <= y1; y++) {
    const py = y + 0.5;
    for (let x = x0; x <= x1; x++) {
      const px = x + 0.5;
      const t = l2 > 0 ? clamp01(((px - ax) * dx + (py - ay) * dy) / l2) : 0;
      const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
      let c = ((ra + (rb - ra) * t) - d) * inv + 0.5;
      if (c <= 0) continue;
      if (c > 1) c = 1;
      c = c * c * (3 - 2 * c);
      const i = (y * w + x) * 4;
      if (c > (layer[i + 3] as number)) {
        layer[i] = (ca[0] as number) + ((cb[0] as number) - (ca[0] as number)) * t;
        layer[i + 1] = (ca[1] as number) + ((cb[1] as number) - (ca[1] as number)) * t;
        layer[i + 2] = (ca[2] as number) + ((cb[2] as number) - (ca[2] as number)) * t;
        layer[i + 3] = c;
      }
    }
  }
}
