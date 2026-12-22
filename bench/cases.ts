import "../src/engine/ops";
import { EngineCore } from "../src/engine/core";
import type { OpCall } from "../src/shared/types";

export const PALETTE = ["#0b1030", "#7a2b8f", "#ffd9a0", "#2b1a3a", "#ff5fb0", "#ffffff"];

/** Heavy parameter set per op (worst plausible values the schema allows). Ops without an entry only get "default". */
export const HEAVY: Record<string, Record<string, unknown>> = {
  glow: { radius: 12, threshold: 0.3 },
  organic_growth: { generations: 7, branchiness: 1, origins: [{ x: 30, y: 100 }, { x: 70, y: 100 }] },
  scatter: { count: 2000, sizeMax: 3 },
  blob_cluster: { count: 24, sizeMin: 10, sizeMax: 40 },
  blur: { radius: 15 },
  brush_texture: { strokeLength: 10, density: 1 },
  warp: { octaves: 5, strength: 20 },
  smudge: { length: 15 },
  ripple: { wavelength: 2, amplitude: 10 },
  swirl: { radius: 100, angle: 720 },
  noise_texture: { scale: 100 },
  stroke_path: { width: 20, softness: 5 },
  freeform: { softness: 10, rim: 1 },
  reflection: { ripple: 1 },
  pixel_sort: { thresholdLo: 0, thresholdHi: 1 },
  color_mutate: { scale: 100, amount: 1 },
};

export function makeCore(size: 256 | 512): EngineCore {
  const core = new EngineCore({ size, seed: 1234 });
  core.runOps({
    round: 0, palette: PALETTE, techniques: [],
    calls: [
      { op: "sky_gradient", params: {} },
      { op: "noise_texture", params: { scale: 6, contrast: 0.7, color: "#ffffff" }, opacity: 0.4, blend: "overlay" },
      { op: "shape", params: { kind: "circle", rect: { x: 30, y: 30, w: 40, h: 40 }, color: "#ff5fb0" } },
      { op: "terrain_layer", params: {} },
    ],
  });
  return core;
}

export function callFor(op: string, params: Record<string, unknown>): OpCall {
  return { op, params };
}

/** Worst-case round: 8 ops, 3 high-cost (glow r12, warp, organic_growth). */
export function worstRound(): OpCall[] {
  return [
    { op: "sky_gradient", params: {} },
    { op: "scatter", params: HEAVY.scatter ?? {} },
    { op: "blur", params: HEAVY.blur ?? {} },
    { op: "radial_light", params: {} },
    { op: "organic_growth", params: HEAVY.organic_growth ?? {} },
    { op: "warp", params: HEAVY.warp ?? {} },
    { op: "glow", params: HEAVY.glow ?? {} },
    { op: "vignette", params: {} },
  ];
}

export interface BenchRow { name: string; op: string; variant: string; size: number; mean: number; p95: number; min: number; samples: number }

export function p95(samples: number[]): number {
  const s = [...samples].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil(s.length * 0.95) - 1)] ?? 0;
}
