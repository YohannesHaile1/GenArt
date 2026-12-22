import { describe, expect, it } from "vitest";
import { composite } from "../../src/engine/blend";
import { createBuffer } from "../../src/engine/buffer";
import type { BlendMode } from "../../src/shared/types";

const base = [0.5, 0.25, 0.75];
const lay = [0.8, 0.6, 0.2];

const screen = (b: number, s: number): number => 1 - (1 - b) * (1 - s);
const ref: Record<BlendMode, (b: number, s: number) => number> = {
  normal: (_b, s) => s,
  multiply: (b, s) => b * s,
  screen,
  add: (b, s) => Math.min(1, b + s),
  lighten: (b, s) => Math.max(b, s),
  darken: (b, s) => Math.min(b, s),
  overlay: (b, s) => (b <= 0.5 ? 2 * b * s : screen(2 * b - 1, s)),
  soft_light: (b, s) => {
    if (s <= 0.5) return b - (1 - 2 * s) * b * (1 - b);
    const d = b <= 0.25 ? ((16 * b - 12) * b + 4) * b : Math.sqrt(b);
    return b + (2 * s - 1) * (d - b);
  },
};

function run(mode: BlendMode, opts: { mask?: number; opacity?: number; layerA?: number } = {}): number[] {
  const buf = createBuffer(1, 1);
  buf.data.set([...base, 1]);
  const layer = new Float32Array([...lay, opts.layerA ?? 1]);
  composite(buf, layer, new Float32Array([opts.mask ?? 1]), opts.opacity ?? 1, mode);
  return Array.from(buf.data);
}

describe("composite", () => {
  for (const mode of Object.keys(ref) as BlendMode[]) {
    it(`${mode} matches the reference formula`, () => {
      const out = run(mode);
      for (let c = 0; c < 3; c++) expect(out[c]).toBeCloseTo(ref[mode](base[c] as number, lay[c] as number), 5);
      expect(out[3]).toBeCloseTo(1, 6);
    });
  }
  it("opacity 0.5 normal is the midpoint", () => {
    const out = run("normal", { opacity: 0.5 });
    for (let c = 0; c < 3; c++) expect(out[c]).toBeCloseTo(((base[c] as number) + (lay[c] as number)) / 2, 5);
  });
  it("mask scales coverage", () => {
    const out = run("normal", { mask: 0.5 });
    expect(out[0]).toBeCloseTo(0.65, 5);
  });
  it("mask 0 leaves the buffer unchanged", () => {
    expect(run("multiply", { mask: 0 })).toEqual([...base, 1].map((v) => Math.fround(v)));
  });
  it("layer alpha 0 leaves the buffer unchanged", () => {
    expect(run("screen", { layerA: 0 })).toEqual([...base, 1].map((v) => Math.fround(v)));
  });
  it("blends onto a transparent base by taking the layer colour", () => {
    const buf = createBuffer(1, 1);
    composite(buf, new Float32Array([...lay, 1]), new Float32Array([0.5]), 1, "multiply");
    expect(buf.data[3]).toBeCloseTo(0.5, 6);
    expect(buf.data[0]).toBeCloseTo(0.8, 5);
  });
  it("never writes NaN or ±Infinity, whatever the layer, mask or opacity holds", () => {
    const bad = [NaN, Infinity, -Infinity];
    for (const mode of Object.keys(ref) as BlendMode[]) {
      for (const v of bad) {
        const cases: { layer: number[]; mask: number; opacity: number }[] = [
          { layer: [v, 0.5, 0.5, 1], mask: 1, opacity: 1 },
          { layer: [0.5, v, v, 1], mask: 1, opacity: 1 },
          { layer: [0.5, 0.5, 0.5, v], mask: 1, opacity: 1 },
          { layer: [0.5, 0.5, 0.5, 1], mask: v, opacity: 1 },
          { layer: [0.5, 0.5, 0.5, 1], mask: 1, opacity: v },
        ];
        for (const c of cases) {
          for (const startA of [1, 0.5, 0]) {
            const buf = createBuffer(1, 1);
            buf.data.set([0, 0.25, 1, startA]);
            composite(buf, new Float32Array(c.layer), new Float32Array([c.mask]), c.opacity, mode);
            for (const x of buf.data) {
              expect(Number.isFinite(x), `${mode} ${JSON.stringify(c)} -> ${Array.from(buf.data)}`).toBe(true);
              expect(x).toBeGreaterThanOrEqual(0);
              expect(x).toBeLessThanOrEqual(1);
            }
          }
        }
      }
    }
  });
});
