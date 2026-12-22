import { describe, expect, it } from "vitest";
import { createRng } from "../../src/shared/rng";

function seq(r: { next(): number }, n: number): number[] {
  return Array.from({ length: n }, () => r.next());
}

describe("rng", () => {
  it("same seed same sequence", () => {
    expect(seq(createRng(42), 1000)).toEqual(seq(createRng(42), 1000));
  });
  it("different seeds differ", () => {
    expect(seq(createRng(1), 10)).not.toEqual(seq(createRng(2), 10));
  });
  it("next in [0,1)", () => {
    const xs = seq(createRng(5), 10000);
    expect(xs.every((x) => x >= 0 && x < 1)).toBe(true);
    const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
    expect(mean).toBeGreaterThan(0.48);
    expect(mean).toBeLessThan(0.52);
  });
  it("int inclusive bounds", () => {
    const r = createRng(9);
    const s = new Set<number>();
    for (let i = 0; i < 1000; i++) s.add(r.int(3, 5));
    expect([...s].sort()).toEqual([3, 4, 5]);
  });
  it("range and pick stay in bounds", () => {
    const r = createRng(3);
    for (let i = 0; i < 100; i++) {
      const v = r.range(2, 4);
      expect(v >= 2 && v < 4).toBe(true);
      expect(["a", "b"]).toContain(r.pick(["a", "b"]));
    }
  });
  it("fork deterministic and distinct", () => {
    const f3a = seq(createRng(7).fork(3), 20);
    const f3b = seq(createRng(7).fork(3), 20);
    const f4 = seq(createRng(7).fork(4), 20);
    const parent = seq(createRng(7), 20);
    expect(f3a).toEqual(f3b);
    expect(f3a).not.toEqual(f4);
    expect(f3a).not.toEqual(parent);
    const p = createRng(7);
    p.fork(3);
    expect(seq(p, 20)).toEqual(parent);
  });
});
