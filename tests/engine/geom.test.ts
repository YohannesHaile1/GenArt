import { describe, expect, it } from "vitest";
import { catmullRom, distToSegment, fillPolygonCoverage } from "../../src/engine/geom";

const square = [{ x: 20, y: 20 }, { x: 80, y: 20 }, { x: 80, y: 80 }, { x: 20, y: 80 }];

describe("catmullRom", () => {
  it("closed: passes through the original vertices and yields n*samples points", () => {
    const out = catmullRom(square, 6);
    expect(out.length).toBe(4 * 6);
    for (let i = 0; i < square.length; i++) {
      expect(out[i * 6]!.x).toBeCloseTo(square[i]!.x, 9);
      expect(out[i * 6]!.y).toBeCloseTo(square[i]!.y, 9);
    }
  });
  it("open: starts and ends at the end points", () => {
    const out = catmullRom(square, 5, false);
    expect(out.length).toBe(3 * 5 + 1);
    expect(out[0]).toEqual(square[0]);
    expect(out[out.length - 1]!.x).toBeCloseTo(20, 9);
    expect(out[out.length - 1]!.y).toBeCloseTo(80, 9);
  });
  it("is finite for degenerate input", () => {
    for (const p of catmullRom([{ x: 1, y: 1 }, { x: 1, y: 1 }, { x: 1, y: 1 }], 4)) {
      expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
    }
  });
});

describe("distToSegment", () => {
  it("measures perpendicular, endpoint and degenerate distances", () => {
    expect(distToSegment(5, 3, 0, 0, 10, 0)).toBeCloseTo(3);
    expect(distToSegment(-3, 4, 0, 0, 10, 0)).toBeCloseTo(5);
    expect(distToSegment(3, 4, 0, 0, 0, 0)).toBeCloseTo(5);
  });
});

describe("fillPolygonCoverage", () => {
  it("gives exact area, interior 1, exterior 0 and fractional edges", () => {
    const w = 40, h = 40;
    const out = new Float32Array(w * h);
    out.fill(7);
    fillPolygonCoverage([{ x: 10.5, y: 10.25 }, { x: 30.5, y: 10.25 }, { x: 30.5, y: 30.25 }, { x: 10.5, y: 30.25 }], w, h, out);
    let sum = 0;
    for (const v of out) sum += v;
    expect(sum).toBeCloseTo(400, 0);
    expect(out[20 * w + 20]).toBe(1);
    expect(out[2 * w + 2]).toBe(0);
    expect(out[20 * w + 10]).toBeCloseTo(0.5, 2);
  });

  const W = 40;
  const cov = (pts: { x: number; y: number }[], w = W, h = W): Float32Array => {
    const o = new Float32Array(w * h).fill(9);
    fillPolygonCoverage(pts, w, h, o);
    return o;
  };
  const area = (o: Float32Array): number => { let s = 0; for (const v of o) s += v; return s; };
  const P = (...c: number[][]) => c.map(([x, y]) => ({ x: x!, y: y! }));

  it("concave L-shape has the right area and an empty notch", () => {
    const o = cov(P([5, 5], [25, 5], [25, 15], [15, 15], [15, 30], [5, 30]));
    expect(area(o)).toBeCloseTo(20 * 10 + 10 * 15, 0);
    expect(o[25 * W + 25]).toBe(0);
    expect(o[10 * W + 20]).toBe(1);
  });
  it("five-point star drawn as a pentagram has an even-odd empty centre", () => {
    const pts = [0, 2, 4, 1, 3].map((k) => ({ x: 20 + 15 * Math.cos(-Math.PI / 2 + (k * 2 * Math.PI) / 5), y: 20 + 15 * Math.sin(-Math.PI / 2 + (k * 2 * Math.PI) / 5) }));
    const o = cov(pts);
    expect(o[20 * W + 20]).toBe(0);
    expect(o[8 * W + 20]).toBeGreaterThan(0.9); // top arm
  });
  it("bow-tie (self-intersecting) fills both lobes, not the waist gap", () => {
    const o = cov(P([5, 5], [35, 35], [35, 5], [5, 35]));
    expect(o[20 * W + 8]).toBe(1);
    expect(o[20 * W + 32]).toBe(1);
    expect(o[8 * W + 20]).toBe(0);
    expect(o[32 * W + 20]).toBe(0);
  });
  it("partly off-canvas polygon is clipped; fully off-canvas is empty", () => {
    const o = cov(P([-20, -20], [20, -20], [20, 20], [-20, 20]));
    expect(area(o)).toBeCloseTo(400, 0);
    for (const poly of [P([100, 100], [120, 100], [120, 120]), P([-50, -50], [-30, -50], [-30, -30]), P([5, -90], [30, -90], [30, -60])]) {
      expect(area(cov(poly))).toBe(0);
    }
    expect(area(cov(P([30, 30], [90, 30], [90, 90], [30, 90])))).toBeCloseTo(100, 0);
  });
  it("collinear and duplicate points do not break coverage", () => {
    expect(area(cov(P([5, 5], [15, 5], [25, 5], [35, 5])))).toBe(0);
    const sq = cov(P([10, 10], [10, 10], [30, 10], [30, 10], [30, 30], [20, 30], [10, 30], [10, 30]));
    expect(area(sq)).toBeCloseTo(400, 0);
    expect(area(cov(P([7, 7], [7, 7], [7, 7])))).toBe(0);
  });
  it("NaN/Infinity coordinates give finite output", () => {
    for (const pts of [P([NaN, 5], [30, 5], [30, 30]), P([5, 5], [Infinity, 5], [30, 30]), P([5, NaN], [30, 5], [30, 30])]) {
      for (const v of cov(pts)) { expect(Number.isFinite(v)).toBe(true); expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); }
    }
  });
  it("fewer than 3 points gives an empty (zeroed) buffer", () => {
    expect(area(cov([]))).toBe(0);
    expect(area(cov(P([5, 5])))).toBe(0);
    expect(area(cov(P([5, 5], [30, 30])))).toBe(0);
  });
});
