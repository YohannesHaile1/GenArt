import { createBuffer, ScratchPool, type PixelBuffer } from "../../src/engine/buffer";
import { executeCall } from "../../src/engine/execute";
import { createNoise } from "../../src/shared/noise";
import { createRng } from "../../src/shared/rng";
import { hexToLinear } from "../../src/shared/color";
import type { BlendMode, Color, OpResult, Region } from "../../src/shared/types";

export interface RunOpOptions {
  size?: number;
  seed?: number;
  region?: Region;
  opacity?: number;
  blend?: BlendMode;
  palette?: Color[];
  init?: (b: PixelBuffer) => void;
}

export const DEFAULT_PALETTE: Color[] = ["#1b2a49", "#e8c547", "#d1495b", "#2e8b57"];

/** Deterministic non-flat starting canvas (a diagonal gradient) so filters have content to read. */
export function defaultInit(b: PixelBuffer): void {
  const { width: w, height: h, data } = b;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      data[i] = x / w;
      data[i + 1] = y / h;
      data[i + 2] = 0.5 * (1 - x / w);
      data[i + 3] = 1;
    }
  }
}

export function runOp(name: string, params: Record<string, unknown>, o: RunOpOptions = {}): { buf: PixelBuffer; result: OpResult } {
  const size = o.size ?? 64;
  const buf = createBuffer(size, size);
  (o.init ?? defaultInit)(buf);
  const pool = new ScratchPool(size, size);
  const rng = createRng(o.seed ?? 1);
  const palette = (o.palette ?? DEFAULT_PALETTE).map((c) => hexToLinear(c));
  const result = executeCall(
    { buf, pool, noiseFor: (r) => createNoise(r.fork(0x6e6f)), palette },
    {
      op: name,
      params,
      ...(o.region !== undefined ? { region: o.region } : {}),
      ...(o.opacity !== undefined ? { opacity: o.opacity } : {}),
      ...(o.blend !== undefined ? { blend: o.blend } : {}),
    },
    0,
    rng,
  );
  return { buf, result };
}

/** FNV-1a over Math.round(v * 1e4). */
export function hashBuf(b: PixelBuffer): string {
  let h = 0x811c9dc5;
  const d = b.data;
  for (let i = 0; i < d.length; i++) {
    h ^= Math.round((d[i] as number) * 1e4) | 0;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

/** Mean RGBA over the pixel rectangle [x0,x1) x [y0,y1). */
export function meanRegion(b: PixelBuffer, x0: number, y0: number, x1: number, y1: number): [number, number, number, number] {
  const s = [0, 0, 0, 0];
  let n = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * b.width + x) * 4;
      for (let k = 0; k < 4; k++) s[k] = (s[k] as number) + (b.data[i + k] as number);
      n++;
    }
  }
  const d = n || 1;
  return [(s[0] as number) / d, (s[1] as number) / d, (s[2] as number) / d, (s[3] as number) / d];
}
