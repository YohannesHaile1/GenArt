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
});
