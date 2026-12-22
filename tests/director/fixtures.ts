import type { Color, MemorySnapshot, TechniqueDef } from "../../src/shared/types";

/** Scripted artist turns (raw, as the backend would return them) for Director tests. */

export const PALETTE: Color[] = ["#336699", "#b21f1f", "#fdbb2d", "#0b1030"];

export const SKY = { op: "sky_gradient", params: { stops: [{ color: "p0", pos: 0 }, { color: "p2", pos: 100 }] } };
export const TERRAIN = { op: "terrain_layer", params: { baseline: 70, colorTop: "p1", colorBottom: "p3" } };
export const FREEFORM = {
  op: "freeform",
  params: { points: [{ x: 40, y: 40 }, { x: 60, y: 40 }, { x: 55, y: 60 }, { x: 45, y: 60 }], color: "p2" },
};
export const NOISE = { op: "noise_texture", params: { scale: 10, contrast: 0.4 } };
export const VIGNETTE = { op: "vignette", params: { strength: 0.4 } };

export const GLOW_TECH: TechniqueDef = {
  name: "soft-glow",
  description: "a warm radial glow",
  params: ["c"],
  steps: [{ op: "radial_light", region: "$region", params: { color: "$c", radius: 20 } }],
};
export const USE_GLOW = { op: "technique:soft-glow", params: { c: "p2" } };

export const t = (stage: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  stage,
  thought: `${stage} thought`,
  ops: [],
  ...extra,
});

export const FINISH4 = { verdict: { rating: 4, reason: "the lighthouse reads clearly" } };

/** interpret → compose → experiment (define) → evolve (use) → refine → finish 4 */
export function happyTurns(): unknown[] {
  return [
    t("interpret", { thought: "A lighthouse at dusk, warm against a cool sky.", palette: PALETTE, ops: [SKY] }),
    t("compose", { ops: [TERRAIN, FREEFORM] }),
    t("experiment", { defineTechniques: [GLOW_TECH], ops: [NOISE] }),
    t("evolve", { ops: [USE_GLOW] }),
    t("refine", { ops: [VIGNETTE] }),
    t("refine", { finish: FINISH4 }),
  ];
}

export function techLibrary(n: number): TechniqueDef[] {
  return Array.from({ length: n }, (_, i) => ({
    name: `tech-${i}`,
    description: `technique ${i}`,
    params: [],
    steps: [{ op: "blur", params: { radius: 1 } }],
  }));
}

export const memoryWith = (notes: string, techniques: TechniqueDef[] = []): MemorySnapshot => ({
  version: 3,
  notes,
  techniques,
  pieceCount: 2,
});
