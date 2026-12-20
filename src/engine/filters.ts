import type { PixelBuffer } from "./buffer";

/** Bilinear sample of RGBA float data. Integer coordinates are pixel centres; out-of-range clamps to the edge. */
export function sampleBilinearData(d: Float32Array, w: number, h: number, x: number, y: number, out: Float32Array): void {
  if (x < 0) x = 0; else if (x > w - 1) x = w - 1;
  if (y < 0) y = 0; else if (y > h - 1) y = h - 1;
  const x0 = x | 0, y0 = y | 0;
  const x1 = x0 + 1 < w ? x0 + 1 : x0, y1 = y0 + 1 < h ? y0 + 1 : y0;
  const fx = x - x0, fy = y - y0;
  const a = (y0 * w + x0) * 4, b = (y0 * w + x1) * 4, c = (y1 * w + x0) * 4, e = (y1 * w + x1) * 4;
  const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
  for (let k = 0; k < 4; k++) {
    out[k] = (d[a + k] as number) * w00 + (d[b + k] as number) * w10 + (d[c + k] as number) * w01 + (d[e + k] as number) * w11;
  }
}

export function sampleBilinear(buf: PixelBuffer, x: number, y: number, out4: Float32Array): void {
  sampleBilinearData(buf.data, buf.width, buf.height, x, y, out4);
}

/**
 * Separable running-sum box blur (cost independent of radius). Fractional radii weight the two outer taps.
 * Edges use half-sample reflection, which preserves the image mean exactly. `src`, `dst` and `tmp` must be distinct
 * and at least w*h*4 long.
 */
export function boxBlurRGBA(src: Float32Array, dst: Float32Array, w: number, h: number, radiusPx: number, tmp: Float32Array): void {
  const n = w * h * 4;
  if (!(radiusPx > 1e-6) || w < 3 || h < 3) {
    for (let i = 0; i < n; i++) dst[i] = src[i] as number;
    return;
  }
  const lim = Math.min(w, h) - 2;
  let r = Math.floor(radiusPx);
  let f = radiusPx - r;
  if (r >= lim) { r = lim; f = 0; }
  const inv = 1 / (2 * r + 1 + 2 * f);

  // Horizontal: src -> tmp.
  const refW = (i: number): number => (i < 0 ? -i - 1 : i >= w ? 2 * w - 1 - i : i);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let s0 = 0, s1 = 0, s2 = 0, s3 = 0;
    for (let j = -r; j <= r; j++) {
      const p = (row + refW(j)) * 4;
      s0 += src[p] as number; s1 += src[p + 1] as number; s2 += src[p + 2] as number; s3 += src[p + 3] as number;
    }
    for (let x = 0; x < w; x++) {
      const o = (row + x) * 4;
      if (f > 0) {
        const pl = (row + refW(x - r - 1)) * 4, pr = (row + refW(x + r + 1)) * 4;
        tmp[o] = (s0 + f * ((src[pl] as number) + (src[pr] as number))) * inv;
        tmp[o + 1] = (s1 + f * ((src[pl + 1] as number) + (src[pr + 1] as number))) * inv;
        tmp[o + 2] = (s2 + f * ((src[pl + 2] as number) + (src[pr + 2] as number))) * inv;
        tmp[o + 3] = (s3 + f * ((src[pl + 3] as number) + (src[pr + 3] as number))) * inv;
      } else {
        tmp[o] = s0 * inv; tmp[o + 1] = s1 * inv; tmp[o + 2] = s2 * inv; tmp[o + 3] = s3 * inv;
      }
      const pa = (row + refW(x + 1 + r)) * 4, pb = (row + refW(x - r)) * 4;
      s0 += (src[pa] as number) - (src[pb] as number);
      s1 += (src[pa + 1] as number) - (src[pb + 1] as number);
      s2 += (src[pa + 2] as number) - (src[pb + 2] as number);
      s3 += (src[pa + 3] as number) - (src[pb + 3] as number);
    }
  }

  // Vertical: tmp -> dst, one running sum per column, row by row for cache locality.
  const refH = (i: number): number => (i < 0 ? -i - 1 : i >= h ? 2 * h - 1 - i : i);
  const sums = new Float64Array(w * 4);
  for (let j = -r; j <= r; j++) {
    const base = refH(j) * w * 4;
    for (let k = 0; k < w * 4; k++) sums[k] = (sums[k] as number) + (tmp[base + k] as number);
  }
  for (let y = 0; y < h; y++) {
    const o = y * w * 4;
    if (f > 0) {
      const bl = refH(y - r - 1) * w * 4, br = refH(y + r + 1) * w * 4;
      for (let k = 0; k < w * 4; k++) dst[o + k] = ((sums[k] as number) + f * ((tmp[bl + k] as number) + (tmp[br + k] as number))) * inv;
    } else {
      for (let k = 0; k < w * 4; k++) dst[o + k] = (sums[k] as number) * inv;
    }
    const ba = refH(y + 1 + r) * w * 4, bb = refH(y - r) * w * 4;
    for (let k = 0; k < w * 4; k++) sums[k] = (sums[k] as number) + (tmp[ba + k] as number) - (tmp[bb + k] as number);
  }
}

/** Three box passes approximating a Gaussian of the given sigma (px). `a`, `b`, `tmp` are scratch; src/dst/a/b/tmp must be distinct. */
export function blur3(src: Float32Array, dst: Float32Array, w: number, h: number, sigma: number, a: Float32Array, b: Float32Array, tmp: Float32Array): void {
  const r = (Math.sqrt(4 * sigma * sigma + 1) - 1) / 2;
  boxBlurRGBA(src, a, w, h, r, tmp);
  boxBlurRGBA(a, b, w, h, r, tmp);
  boxBlurRGBA(b, dst, w, h, r, tmp);
}
