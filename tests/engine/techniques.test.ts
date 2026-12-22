import { describe, expect, it } from "vitest";
import { expandCall, regionBounds } from "../../src/engine/techniques";
import type { OpCall, TechniqueDef } from "../../src/shared/types";

const rect = { kind: "rect", rect: { x: 10, y: 10, w: 20, h: 20 } } as const;
const tech = (name: string, steps: TechniqueDef["steps"], params: string[] = []): TechniqueDef => ({ name, description: "d", params, steps });
const call = (name: string, extra: Partial<OpCall> = {}): OpCall => ({ op: `technique:${name}`, params: {}, ...extra });
const fills = (n: number) => Array.from({ length: n }, () => ({ op: "fill", params: {} }));

describe("expandCall", () => {
  it("passes plain ops through", () => {
    const c: OpCall = { op: "fill", params: {} };
    expect(expandCall(c, []).calls).toEqual([c]);
  });
  it("substitutes params and region", () => {
    const lib = [tech("ember-bloom", [
      { op: "radial_light", region: "$region", params: { color: "$color", intensity: "$intensity" } },
      { op: "glow", params: { intensity: "$intensity", radius: "$missing" } },
    ], ["color", "intensity"])];
    const r = expandCall(call("ember-bloom", { region: rect, params: { color: "#ff8800", intensity: 0.7 } }), lib);
    expect(r.error).toBeUndefined();
    expect(r.calls).toHaveLength(2);
    expect(r.calls[0]).toMatchObject({ op: "radial_light", region: rect, params: { color: "#ff8800", intensity: 0.7 }, seedOffset: 0 });
    expect(r.calls[1]).toMatchObject({ op: "glow", region: rect, params: { intensity: 0.7 }, seedOffset: 1 });
    expect(r.calls[1]?.params).not.toHaveProperty("radius");
  });
  it("maps relative regions into caller bounds", () => {
    const lib = [tech("t", [{ op: "fill", region: { relative: { x: 50, y: 0, w: 50, h: 100 } }, params: {} }])];
    const r = expandCall(call("t", { region: rect }), lib);
    expect(r.calls[0]?.region).toEqual({ kind: "rect", rect: { x: 20, y: 10, w: 10, h: 20 } });
  });
  it("derives seedOffset", () => {
    const lib = [tech("t", fills(3))];
    expect(expandCall(call("t", { seedOffset: 2 }), lib).calls.map((c) => c.seedOffset)).toEqual([62, 63, 64]);
  });
  it("allows depth 3, rejects depth 4", () => {
    const lib = [
      tech("a", [{ op: "technique:b", params: {} }]),
      tech("b", [{ op: "technique:c", params: {} }]),
      tech("c", [{ op: "technique:d", params: {} }]),
      tech("d", fills(1)),
    ];
    expect(expandCall(call("b"), lib).calls).toHaveLength(1);
    expect(expandCall(call("a"), lib)).toEqual({ calls: [], error: "technique too deep" });
  });
  it("detects cycles", () => {
    const lib = [tech("a", [{ op: "technique:b", params: {} }]), tech("b", [{ op: "technique:a", params: {} }])];
    expect(expandCall(call("a"), lib)).toEqual({ calls: [], error: "technique cycle: a→b→a" });
  });
  it("caps total ops", () => {
    const lib = [
      tech("a", [...fills(6), { op: "technique:b", params: {} }]),
      tech("b", [...fills(6), { op: "technique:c", params: {} }]),
      tech("c", fills(6)),
    ];
    expect(expandCall(call("a"), lib)).toEqual({ calls: [], error: "technique expands to too many ops" });
  });
  it("reports unknown techniques", () => {
    expect(expandCall(call("x"), [])).toEqual({ calls: [], error: "unknown technique: x" });
  });
});

describe("expandCall safety and opacity", () => {
  it("drops prototype keys from params", () => {
    const params = JSON.parse('{"__proto__":{"x":1},"color":"$c"}') as Record<string, unknown>;
    const callParams = JSON.parse('{"c":{"__proto__":{"y":2},"k":1}}') as Record<string, unknown>;
    const lib = [tech("t", [{ op: "fill", params }], ["c"])];
    const r = expandCall(call("t", { params: callParams }), lib);
    const p = r.calls[0]?.params as Record<string, unknown>;
    expect(Object.getPrototypeOf(p)).toBe(Object.prototype);
    expect((p as { x?: number }).x).toBeUndefined();
    const cv = p.color as Record<string, unknown>;
    expect(Object.getPrototypeOf(cv)).toBe(Object.prototype);
    expect((cv as { y?: number }).y).toBeUndefined();
    expect(cv.k).toBe(1);
  });
  it("multiplies caller opacity into step opacity", () => {
    const lib = [tech("t", [{ op: "fill", params: {}, opacity: 0.5 }, { op: "fill", params: {} }, { op: "fill", params: {}, opacity: "$o" }], ["o"])];
    const r = expandCall(call("t", { opacity: 0.5, params: { o: 0.4 } }), lib);
    expect(r.calls.map((c) => c.opacity)).toEqual([0.25, 0.5, 0.2]);
    expect(expandCall(call("t"), lib).calls[1]?.opacity).toBeUndefined();
  });
  it("coerces seedOffset and tolerates non-object step params", () => {
    const lib = [tech("t", [{ op: "fill", params: "junk" as never }])];
    const r = expandCall(call("t", { seedOffset: "2" as never }), lib);
    expect(r.calls[0]).toMatchObject({ params: {}, seedOffset: 62 });
  });
});

describe("regionBounds", () => {
  it("handles all/rect/polygon", () => {
    expect(regionBounds(undefined)).toEqual({ x: 0, y: 0, w: 100, h: 100 });
    expect(regionBounds({ kind: "all" })).toEqual({ x: 0, y: 0, w: 100, h: 100 });
    expect(regionBounds(rect)).toEqual({ x: 10, y: 10, w: 20, h: 20 });
    expect(regionBounds({ kind: "polygon", points: [{ x: 5, y: 6 }, { x: 15, y: 6 }, { x: 10, y: 26 }] })).toEqual({ x: 5, y: 6, w: 10, h: 20 });
  });
});
