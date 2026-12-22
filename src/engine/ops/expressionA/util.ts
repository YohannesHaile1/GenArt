import { linearToOklab, oklabToLinear } from "../../../shared/color";

export const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

export function smoothstep(a: number, b: number, x: number): number {
  if (b <= a) return x >= b ? 1 : 0;
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}

/** OKLab -> linear RGB; out-of-gamut colors are pulled in by reducing chroma (bisection), then clamped. */
export function labToGamut(L: number, a: number, b: number, out: Float32Array | number[], o: number): void {
  const Lc = clamp01(L);
  let c = oklabToLinear([Lc, a, b]);
  const inGamut = (v: number[]): boolean => v[0]! >= -1e-4 && v[0]! <= 1.0001 && v[1]! >= -1e-4 && v[1]! <= 1.0001 && v[2]! >= -1e-4 && v[2]! <= 1.0001;
  if (!inGamut(c)) {
    let lo = 0, hi = 1;
    for (let i = 0; i < 7; i++) {
      const mid = (lo + hi) / 2;
      if (inGamut(oklabToLinear([Lc, a * mid, b * mid]))) lo = mid; else hi = mid;
    }
    c = oklabToLinear([Lc, a * lo, b * lo]);
  }
  out[o] = clamp01(c[0]!);
  out[o + 1] = clamp01(c[1]!);
  out[o + 2] = clamp01(c[2]!);
}

export { linearToOklab };
