import { srgbEncode, type LinearColor } from "../shared/color";

export interface PixelBuffer { width: number; height: number; data: Float32Array }

export function createBuffer(w: number, h: number): PixelBuffer {
  return { width: w, height: h, data: new Float32Array(w * h * 4) };
}

export function clearBuffer(b: PixelBuffer, c: LinearColor, a = 1): void {
  const d = b.data;
  for (let i = 0; i < d.length; i += 4) {
    d[i] = c[0];
    d[i + 1] = c[1];
    d[i + 2] = c[2];
    d[i + 3] = a;
  }
}

const LUT_SIZE = 4096;
const LUT = new Uint8Array(LUT_SIZE);
for (let i = 0; i < LUT_SIZE; i++) LUT[i] = Math.round(srgbEncode(i / (LUT_SIZE - 1)) * 255);

function lut(v: number): number {
  const c = v < 0 ? 0 : v > 1 ? 1 : v;
  return LUT[Math.round(c * (LUT_SIZE - 1))] as number;
}

export function toRGBA8(b: PixelBuffer, out: Uint8ClampedArray): void {
  const d = b.data;
  for (let i = 0; i < d.length; i += 4) {
    out[i] = lut(d[i] as number);
    out[i + 1] = lut(d[i + 1] as number);
    out[i + 2] = lut(d[i + 2] as number);
    const a = d[i + 3] as number;
    out[i + 3] = Math.round((a < 0 ? 0 : a > 1 ? 1 : a) * 255);
  }
}

/** Box-filter resize to size x size. */
export function downsample(b: PixelBuffer, size: number): PixelBuffer {
  const out = createBuffer(size, size);
  const sums = new Float64Array(size * size * 4);
  const counts = new Uint32Array(size * size);
  const { width: w, height: h, data } = b;
  for (let y = 0; y < h; y++) {
    const ty = Math.floor((y * size) / h);
    for (let x = 0; x < w; x++) {
      const t = ty * size + Math.floor((x * size) / w);
      const s = (y * w + x) * 4;
      const o = t * 4;
      sums[o] = (sums[o] as number) + (data[s] as number);
      sums[o + 1] = (sums[o + 1] as number) + (data[s + 1] as number);
      sums[o + 2] = (sums[o + 2] as number) + (data[s + 2] as number);
      sums[o + 3] = (sums[o + 3] as number) + (data[s + 3] as number);
      counts[t] = (counts[t] as number) + 1;
    }
  }
  for (let t = 0; t < size * size; t++) {
    const o = t * 4;
    const n = counts[t] as number;
    if (n > 0) {
      for (let k = 0; k < 4; k++) out.data[o + k] = (sums[o + k] as number) / n;
    } else {
      // Upscale gap: nearest source pixel.
      const sx = Math.min(w - 1, Math.floor(((t % size) * w) / size));
      const sy = Math.min(h - 1, Math.floor((Math.floor(t / size) * h) / size));
      const s = (sy * w + sx) * 4;
      for (let k = 0; k < 4; k++) out.data[o + k] = data[s + k] as number;
    }
  }
  return out;
}

export class ScratchPool {
  private readonly layerBuf: Float32Array;
  private readonly maskBuf: Float32Array;
  private readonly temps: Float32Array[] = [];
  constructor(private readonly w: number, private readonly h: number) {
    this.layerBuf = new Float32Array(w * h * 4);
    this.maskBuf = new Float32Array(w * h);
  }
  layer(): Float32Array { return this.layerBuf; }
  mask(): Float32Array { return this.maskBuf; }
  temp(i: number): Float32Array {
    let t = this.temps[i];
    if (!t) {
      t = new Float32Array(this.w * this.h * 4);
      this.temps[i] = t;
    }
    return t;
  }
}
