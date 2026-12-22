import { describe, expect, it } from "vitest";
import { EngineCore } from "../../src/engine/core";
import { hexToLinear } from "../../src/shared/color";
import type { RunOpsRequest } from "../../src/engine/core";
import { registerOp } from "../../src/engine/registry";
import type { OpCall, TechniqueDef } from "../../src/shared/types";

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
  it("keeps palette index alignment around a malformed entry", () => {
    const c = new EngineCore({ size: 256, seed: 1 });
    c.fresh("#ffffff");
    c.runOps({ round: 1, calls: [{ op: "fill", params: { color: "p1" } }], palette: ["#ffffff", "nope", "#ff0000"], techniques: [] });
    // p1 is malformed: falls back to fill's default (black), not to red.
    expect(Array.from(c.buf.data.slice(0, 3))).toEqual([0, 0, 0]);
    c.fresh("#ffffff");
    c.runOps({ round: 1, calls: [{ op: "fill", params: { color: "p2" } }], palette: ["#ffffff", "nope", "#ff0000"], techniques: [] });
    expect(c.buf.data[0]).toBeCloseTo(1, 5);
    expect(c.buf.data[1]).toBeCloseTo(0, 5);
  });
  it("survives junk input: one result per call, canvas stays finite and in range", () => {
    const c = new EngineCore({ size: 256, seed: 3 });
    const poly = Array.from({ length: 200 }, (_, i) => ({ x: (i * 7) % 130 - 15, y: (i * 11) % 130 - 15 }));
    const calls = [
      null,
      { op: "fill", params: "oops" },
      { op: "fill", params: { color: "#336699" }, region: { kind: "rect", rect: null } },
      { op: "fill", params: { color: "#336699" }, region: { kind: "polygon", points: "x" } },
      { op: "fill", params: { color: "#336699" }, opacity: "0.5" },
      { op: "fill", params: { color: "#336699" }, blend: "wobble" },
      { op: "fill", params: { color: "#336699" }, seedOffset: "5" },
      { op: "fill", params: { color: "#336699" }, region: { kind: "polygon", points: poly, feather: "10" } },
      { op: 42, params: {} },
      "fill",
    ];
    const r = c.runOps({ round: 1, calls: calls as never, palette: ["#000000"], techniques: [] });
    expect(r.results).toHaveLength(calls.length);
    expect(r.results.map((x) => x.index)).toEqual(calls.map((_, i) => i));
    expect(r.results[0]).toMatchObject({ ok: false, error: "invalid call" });
    expect(r.results[2]?.ok).toBe(false);
    expect(r.results[3]?.ok).toBe(false);
    expect(r.results[7]?.ok).toBe(true);
    for (const v of c.buf.data) {
      expect(Number.isFinite(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
    expect(c.runOps({ round: 2, calls: "nope" as never, palette: null as never, techniques: [] }).results).toEqual([]);
  });
});

describe("techniques and high-cost cap", () => {
  const HIGH = "test_high_cost";
  registerOp({ name: HIGH, family: "expression", summary: "t", params: { v: { type: "number", default: 1, min: 0, max: 1, desc: "v" } }, cost: "high", mode: "paint", run(ctx, p) { for (let i = 0; i < ctx.layer.length; i += 4) { ctx.layer[i] = p.v; ctx.layer[i + 1] = ctx.rng.next(); ctx.layer[i + 2] = 0; ctx.layer[i + 3] = 1; } } });
  const lib: TechniqueDef[] = [{ name: "twin", description: "d", params: [], steps: [{ op: HIGH, params: {} }, { op: HIGH, params: {} }] }];
  const highCall: OpCall = { op: HIGH, params: {} };

  it("defers high-cost ops beyond 3 per round", () => {
    const c = new EngineCore({ size: 256, seed: 1 });
    const r = c.runOps({ round: 1, calls: Array.from({ length: 5 }, () => highCall), palette: [], techniques: [] });
    expect(r.results.map((x) => x.ok)).toEqual([true, true, true, false, false]);
    expect(r.results[3]?.error).toBe("deferred: too many high-cost ops this round");
    expect(r.results.map((x) => x.index)).toEqual([0, 1, 2, 3, 4]);
  });
  it("counts expanded high ops and maps one result per original call", () => {
    const c = new EngineCore({ size: 256, seed: 1 });
    const r = c.runOps({
      round: 1,
      calls: [{ op: "technique:twin", params: {} }, { op: "technique:twin", params: {} }, { op: "fill", params: {} }],
      palette: [], techniques: lib,
    });
    expect(r.results).toHaveLength(3);
    expect(r.results[0]).toMatchObject({ index: 0, ok: true });
    expect(r.results[1]?.ok).toBe(false);
    expect(r.results[1]?.error).toBe("technique:twin: deferred: too many high-cost ops this round");
    expect(r.results[2]).toMatchObject({ index: 2, ok: true });
  });
  it("reports unknown techniques per call", () => {
    const c = new EngineCore({ size: 256, seed: 1 });
    const r = c.runOps({ round: 1, calls: [{ op: "technique:nope", params: {} }, { op: "fill", params: {} }], palette: [], techniques: [] });
    expect(r.results[0]?.error).toBe("technique:nope: unknown technique: nope");
    expect(r.results[1]?.ok).toBe(true);
  });

  it("defers a technique atomically: no step paints when it does not fit", () => {
    const a = new EngineCore({ size: 256, seed: 1 });
    const b = new EngineCore({ size: 256, seed: 1 });
    const two = [highCall, highCall];
    const r = a.runOps({ round: 1, calls: [...two, { op: "technique:twin", params: {} }], palette: [], techniques: lib });
    b.runOps({ round: 1, calls: two, palette: [], techniques: lib });
    expect(r.results[2]?.ok).toBe(false);
    expect(r.results[2]?.error).toContain("deferred");
    expect(hash(a.buf.data)).toBe(hash(b.buf.data));
    // a deferred call does not consume budget: a later 1-high call still fits
    const c = new EngineCore({ size: 256, seed: 1 });
    const r2 = c.runOps({ round: 1, calls: [highCall, highCall, { op: "technique:twin", params: {} }, highCall], palette: [], techniques: lib });
    expect(r2.results.map((x) => x.ok)).toEqual([true, true, false, true]);
  });
  it("technique step streams do not collide with neighbouring plain calls", () => {
    const tl: TechniqueDef[] = [{ name: "two", description: "d", params: [], steps: [{ op: HIGH, params: { v: 0.5 } }, { op: HIGH, params: { v: 0.25 } }] }];
    const a = new EngineCore({ size: 256, seed: 5 });
    a.runOps({ round: 1, calls: [{ op: "fill", params: {} }, { op: "fill", params: {} }, { op: "technique:two", params: {} }], palette: [], techniques: tl });
    // step 1 of technique at origin 2 (v 0.25) vs plain call at origin 3 with same op/params
    const g1 = a.buf.data[1] as number;
    const b = new EngineCore({ size: 256, seed: 5 });
    b.runOps({ round: 1, calls: [{ op: "fill", params: {} }, { op: "fill", params: {} }, { op: "fill", params: {} }, { op: HIGH, params: { v: 0.25 } }], palette: [], techniques: tl });
    expect(g1).not.toBe(b.buf.data[1]);
    const c = new EngineCore({ size: 256, seed: 5 });
    c.runOps({ round: 1, calls: [{ op: "fill", params: {} }, { op: "fill", params: {} }, { op: "technique:two", params: {} }], palette: [], techniques: tl });
    expect(hash(c.buf.data)).toBe(hash(a.buf.data));
  });
  it("surfaces a failing step error with the technique prefix", () => {
    const tl: TechniqueDef[] = [{ name: "bad", description: "d", params: [], steps: [{ op: "no_such_op", params: {} }] }];
    const r = new EngineCore({ size: 256, seed: 1 }).runOps({ round: 1, calls: [{ op: "technique:bad", params: {} }], palette: [], techniques: tl });
    expect(r.results[0]).toMatchObject({ index: 0, ok: false, error: "technique:bad: unknown op: no_such_op" });
  });
  it("runs nested techniques", () => {
    const tl: TechniqueDef[] = [
      { name: "inner", description: "d", params: ["c"], steps: [{ op: "fill", params: { color: "$c" } }] },
      { name: "outer", description: "d", params: [], steps: [{ op: "technique:inner", params: { c: "#ff0000" } }] },
    ];
    const c = new EngineCore({ size: 256, seed: 1 });
    const r = c.runOps({ round: 1, calls: [{ op: "technique:outer", params: {} }], palette: [], techniques: tl });
    expect(r.results).toHaveLength(1);
    expect(r.results[0]?.ok).toBe(true);
    expect(c.buf.data[0]).toBeCloseTo(1, 5);
  });
  it("tolerates non-array techniques", () => {
    const c = new EngineCore({ size: 256, seed: 1 });
    const r = c.runOps({ round: 1, calls: [{ op: "technique:x", params: {} }, { op: "fill", params: {} }], palette: [], techniques: undefined as unknown as TechniqueDef[] });
    expect(r.results[0]?.error).toBe("technique:x: unknown technique: x");
    expect(r.results[1]?.ok).toBe(true);
  });
});

describe("EngineCore look baseline", () => {
  it("only markLook advances the changedSinceLast baseline", () => {
    const core = new EngineCore({ size: 256, seed: 1 });
    expect(core.hasBaseline()).toBe(false);
    core.summary({ markLook: true });
    expect(core.hasBaseline()).toBe(true);
    core.fresh("#ffffff");
    const a = core.summary().changedSinceLast;
    const b = core.summary().changedSinceLast;
    expect(a).toBeGreaterThan(0.5);
    expect(b).toBe(a);
    core.summary({ markLook: true });
    expect(core.summary().changedSinceLast).toBe(0);
  });
});
