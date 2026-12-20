import { describe, expect, it } from "vitest";
import { EngineCore } from "../../src/engine/core";
import { hexToLinear } from "../../src/shared/color";
import type { RunOpsRequest } from "../../src/engine/core";

const req = (op: string): RunOpsRequest => ({ round: 1, calls: [{ op, params: { color: "#336699" } }], palette: [], techniques: [] });
const hash = (d: Float32Array): number => { let s = 0; for (let i = 0; i < d.length; i++) s += d[i] as number; return Math.round(s * 1000); };

describe("EngineCore", () => {
  it("starts black and opaque", () => {
    const c = new EngineCore({ size: 256, seed: 1 });
    expect(c.buf.width).toBe(256);
    expect(c.buf.height).toBe(256);
    expect(Array.from(c.buf.data.slice(0, 4))).toEqual([0, 0, 0, 1]);
  });
  it("fresh sets all pixels", () => {
    const c = new EngineCore({ size: 256, seed: 1 });
    c.fresh("#ff0000");
    const red = hexToLinear("#ff0000");
    const n = c.buf.data.length;
    expect(Array.from(c.buf.data.slice(n - 4))).toEqual([red[0], red[1], red[2], 1]);
    expect(Array.from(c.buf.data.slice(0, 3))).toEqual([...red]);
  });
  it("fill changes the buffer and is deterministic", () => {
    const a = new EngineCore({ size: 256, seed: 7 });
    const b = new EngineCore({ size: 256, seed: 7 });
    const before = hash(a.buf.data);
    const r = a.runOps(req("fill"));
    b.runOps(req("fill"));
    expect(r.results).toHaveLength(1);
    expect(r.results[0]).toMatchObject({ index: 0, ok: true });
    expect(hash(a.buf.data)).not.toBe(before);
    expect(hash(a.buf.data)).toBe(hash(b.buf.data));
    expect(typeof r.summary.meanLuma).toBe("number");
  });
  it("resolves palette colors per call", () => {
    const c = new EngineCore({ size: 256, seed: 1 });
    c.runOps({ round: 1, calls: [{ op: "fill", params: { color: "p1" } }], palette: ["#000000", "#ff0000", "nope"], techniques: [] });
    expect(c.buf.data[0]).toBeCloseTo(1, 5);
    expect(c.buf.data[1]).toBeCloseTo(0, 5);
  });
  it("reports unknown ops", () => {
    const c = new EngineCore({ size: 256, seed: 1 });
    const r = c.runOps(req("nope"));
    expect(r.results[0]).toMatchObject({ index: 0, ok: false, error: "unknown op: nope" });
  });
  it("calls onFrame once per executed op", () => {
    let n = 0;
    const c = new EngineCore({ size: 256, seed: 1, onFrame: () => { n++; } });
    c.runOps({ round: 1, calls: [{ op: "fill", params: { color: "#336699" } }, { op: "fill", params: { color: "#336699" } }], palette: [], techniques: [] });
    expect(n).toBe(2);
  });
  it("yields one ok result per call even if onFrame throws", () => {
    const c = new EngineCore({ size: 256, seed: 1, onFrame: () => { throw new Error("boom"); } });
    const r = c.runOps({ round: 1, calls: [{ op: "fill", params: { color: "#336699" } }, { op: "fill", params: { color: "#336699" } }], palette: [], techniques: [] });
    expect(r.results).toHaveLength(2);
    expect(r.results.every((x) => x.ok)).toBe(true);
  });
});
