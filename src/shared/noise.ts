import type { Rng } from "./rng";

export interface Noise2D {
  noise(x: number, y: number): number;
  fbm(x: number, y: number, octaves?: number, lacunarity?: number, gain?: number): number;
}

const GRAD: ReadonlyArray<readonly [number, number]> = [
  [1, 1], [-1, 1], [1, -1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1],
];
const F2 = 0.5 * (Math.sqrt(3) - 1);
const G2 = (3 - Math.sqrt(3)) / 6;

export function createNoise(rng: Rng): Noise2D {
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) {
    const j = rng.int(0, i);
    const t = p[i] as number;
    p[i] = p[j] as number;
    p[j] = t;
  }
  const perm = new Uint8Array(512);
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255] as number;

  const corner = (t0: number, x: number, y: number, ii: number, jj: number): number => {
    let t = t0 - x * x - y * y;
    if (t < 0) return 0;
    const g = GRAD[(perm[ii + (perm[jj] as number)] as number) & 7] as readonly [number, number];
    t *= t;
    return t * t * (g[0] * x + g[1] * y);
  };

  const noise = (xin: number, yin: number): number => {
    const s = (xin + yin) * F2;
    const i = Math.floor(xin + s);
    const j = Math.floor(yin + s);
    const t = (i + j) * G2;
    const x0 = xin - (i - t);
    const y0 = yin - (j - t);
    const i1 = x0 > y0 ? 1 : 0;
    const j1 = x0 > y0 ? 0 : 1;
    const ii = i & 255;
    const jj = j & 255;
    const n =
      corner(0.5, x0, y0, ii, jj) +
      corner(0.5, x0 - i1 + G2, y0 - j1 + G2, ii + i1, jj + j1) +
      corner(0.5, x0 - 1 + 2 * G2, y0 - 1 + 2 * G2, ii + 1, jj + 1);
    return Math.max(-1, Math.min(1, 70 * n));
  };

  const fbm = (x: number, y: number, octaves = 4, lacunarity = 2, gain = 0.5): number => {
    let sum = 0;
    let amp = 1;
    let freq = 1;
    let norm = 0;
    for (let o = 0; o < octaves; o++) {
      sum += amp * noise(x * freq, y * freq);
      norm += amp;
      amp *= gain;
      freq *= lacunarity;
    }
    return norm > 0 ? sum / norm : 0;
  };

  return { noise, fbm };
}
