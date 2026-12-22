import { describe, expect, it } from "vitest";
import { validateParams } from "../../src/engine/params";
import type { ParamSchema } from "../../src/engine/registry";
import { hexToLinear, type LinearColor } from "../../src/shared/color";

const palette: LinearColor[] = [hexToLinear("#112233"), hexToLinear("#ff8800"), hexToLinear("#00ff00")];

describe("validateParams", () => {
  it("drops unknown keys with a warning", () => {
    const s: ParamSchema = { a: { type: "number", default: 1, desc: "a" } };
    const r = validateParams(s, { a: 2, zzz: 5 }, palette);
    expect(r.params).toEqual({ a: 2 });
    expect(r.warnings.join(" ")).toContain("zzz");
  });
  it("clamps numbers to max and min with a warning", () => {
    const s: ParamSchema = { a: { type: "number", default: 1, min: 0, max: 10, desc: "a" } };
    const hi = validateParams(s, { a: 99 }, palette);
    expect(hi.params.a).toBe(10);
    expect(hi.warnings.length).toBe(1);
    expect(validateParams(s, { a: -4 }, palette).params.a).toBe(0);
  });
  it("uses defaults for missing and non-numeric values", () => {
    const s: ParamSchema = { a: { type: "number", default: 3, desc: "a" } };
    const m = validateParams(s, {}, palette);
    expect(m.params.a).toBe(3);
    expect(m.warnings).toEqual([]);
    const bad = validateParams(s, { a: "abc" }, palette);
    expect(bad.params.a).toBe(3);
    expect(bad.warnings.length).toBe(1);
    expect(validateParams(s, { a: "4" }, palette).params.a).toBe(4);
    expect(validateParams(s, { a: NaN }, palette).params.a).toBe(3);
  });
  it("tolerates non-object raw input", () => {
    const s: ParamSchema = { a: { type: "number", default: 3, desc: "a" } };
    expect(validateParams(s, null, palette).params.a).toBe(3);
    expect(validateParams(s, [1, 2], palette).params.a).toBe(3);
  });
  it("rounds ints", () => {
    const s: ParamSchema = { n: { type: "int", default: 1, min: 0, max: 10, desc: "n" } };
    expect(validateParams(s, { n: 3.6 }, palette).params.n).toBe(4);
    expect(validateParams(s, { n: 30 }, palette).params.n).toBe(10);
  });
  it("resolves palette indices and hex colors", () => {
    const s: ParamSchema = { c: { type: "color", default: "#000000", desc: "c" } };
    expect(validateParams(s, { c: "p1" }, palette).params.c).toEqual(palette[1]);
    const up = validateParams(s, { c: "P1" }, palette);
    expect(up.params.c).toEqual(palette[1]);
    expect(up.warnings).toEqual([]);
    expect(validateParams(s, { c: "#ff0000" }, palette).params.c).toEqual([1, 0, 0]);
    expect(validateParams(s, {}, palette).params.c).toEqual([0, 0, 0]);
  });
  it("falls back to default for out-of-palette index and bad strings", () => {
    const s: ParamSchema = { c: { type: "color", default: "#ffffff", desc: "c" } };
    const a = validateParams(s, { c: "p9" }, palette);
    expect(a.params.c).toEqual([1, 1, 1]);
    expect(a.warnings.length).toBe(1);
    const b = validateParams(s, { c: "banana" }, palette);
    expect(b.params.c).toEqual([1, 1, 1]);
    expect(b.warnings.length).toBe(1);
    expect(validateParams(s, { c: 5 }, palette).warnings.length).toBe(1);
  });
  it("truncates points to maxItems and clamps coordinates", () => {
    const s: ParamSchema = { pts: { type: "points", default: [], maxItems: 40, desc: "p" } };
    const raw = Array.from({ length: 50 }, (_, i) => ({ x: i * 10 - 100, y: 500 }));
    const r = validateParams(s, { pts: raw }, palette);
    const pts = r.params.pts as { x: number; y: number }[];
    expect(pts).toHaveLength(40);
    expect(pts.every((p) => p.x >= -10 && p.x <= 110 && p.y >= -10 && p.y <= 110)).toBe(true);
    expect(pts[0]).toEqual({ x: -10, y: 110 });
    expect(r.warnings.length).toBeGreaterThan(0);
  });
  it("drops malformed points and enforces minItems", () => {
    const s: ParamSchema = { pts: { type: "points", default: [{ x: 1, y: 2 }], minItems: 2, desc: "p" } };
    const r = validateParams(s, { pts: [{ x: 1, y: 1 }, "x", { x: "a" }] }, palette);
    expect(r.params.pts).toEqual([{ x: 1, y: 2 }]);
    expect(r.warnings.length).toBeGreaterThan(0);
  });
  it("validates point and rect", () => {
    const s: ParamSchema = {
      p: { type: "point", default: { x: 50, y: 50 }, desc: "p" },
      r: { type: "rect", default: { x: 0, y: 0, w: 10, h: 10 }, desc: "r" },
    };
    const r = validateParams(s, { p: { x: 500, y: 20 }, r: { x: 5, y: 5, w: 500, h: 20 } }, palette);
    expect(r.params.p).toEqual({ x: 110, y: 20 });
    expect(r.params.r).toEqual({ x: 5, y: 5, w: 120, h: 20 });
    const d = validateParams(s, { p: 3, r: "no" }, palette);
    expect(d.params.p).toEqual({ x: 50, y: 50 });
    expect(d.params.r).toEqual({ x: 0, y: 0, w: 10, h: 10 });
  });
  it("falls back to default for enum values not in the list", () => {
    const s: ParamSchema = { m: { type: "enum", enum: ["a", "b"], default: "a", desc: "m" } };
    expect(validateParams(s, { m: "b" }, palette).params.m).toBe("b");
    const r = validateParams(s, { m: "zzz" }, palette);
    expect(r.params.m).toBe("a");
    expect(r.warnings.length).toBe(1);
  });
  it("coerces finite numeric enum values to their string form", () => {
    const s: ParamSchema = { angle: { type: "enum", enum: ["0", "90", "180", "270"], default: "0", desc: "a" } };
    const r = validateParams(s, { angle: 90 }, palette);
    expect(r.params.angle).toBe("90");
    expect(r.warnings).toEqual([]);
  });
  it("falls back to default with a warning for numeric enum values not in the list", () => {
    const s: ParamSchema = { angle: { type: "enum", enum: ["0", "90", "180", "270"], default: "0", desc: "a" } };
    const r = validateParams(s, { angle: 45 }, palette);
    expect(r.params.angle).toBe("0");
    expect(r.warnings.length).toBe(1);
  });
  it("falls back to default for non-number, non-string enum values", () => {
    const s: ParamSchema = { angle: { type: "enum", enum: ["0", "90", "180", "270"], default: "0", desc: "a" } };
    const r = validateParams(s, { angle: {} }, palette);
    expect(r.params.angle).toBe("0");
    expect(r.warnings.length).toBe(1);
  });
  it("validates bool, stops and colors", () => {
    const s: ParamSchema = {
      b: { type: "bool", default: false, desc: "b" },
      st: { type: "stops", default: [], maxItems: 3, desc: "s" },
      cs: { type: "colors", default: [], maxItems: 2, desc: "c" },
    };
    const r = validateParams(s, {
      b: true,
      st: [{ pos: 100, color: "#ffffff" }, { pos: -1, color: "p0" }, { pos: 50, color: "#000000" }, { pos: 20, color: "#ff0000" }],
      cs: ["#ff0000", "p2", "#0000ff"],
    }, palette);
    expect(r.params.b).toBe(true);
    const st = r.params.st as { t: number; color: LinearColor }[];
    expect(st).toHaveLength(3);
    expect(st[0]).toEqual({ t: 0, color: palette[0] });
    expect(st[1]?.t).toBe(0.5);
    expect(r.params.cs).toEqual([[1, 0, 0], palette[2]]);
    expect(validateParams(s, { b: "yes" }, palette).params.b).toBe(false);
  });
  it("maps stop pos 0..100 to t 0..1, including defaults", () => {
    const s: ParamSchema = { st: { type: "stops", default: [{ color: "#000000", pos: 0 }, { color: "#ffffff", pos: 100 }], desc: "s" } };
    expect((validateParams(s, { st: [{ color: "#ff0000", pos: 50 }] }, palette).params.st as { t: number }[])[0]?.t).toBe(0.5);
    expect((validateParams(s, {}, palette).params.st as { t: number }[]).map((x) => x.t)).toEqual([0, 1]);
  });
  it("returns defaults by value, not by reference", () => {
    const s: ParamSchema = {
      pts: { type: "points", default: [{ x: 1, y: 2 }], desc: "p" },
      p: { type: "point", default: { x: 5, y: 5 }, desc: "p" },
      r: { type: "rect", default: { x: 0, y: 0, w: 1, h: 1 }, desc: "r" },
    };
    const a = validateParams(s, {}, palette);
    (a.params.pts as { x: number }[])[0]!.x = 99;
    (a.params.pts as unknown[]).push({ x: 0, y: 0 });
    (a.params.p as { x: number }).x = 99;
    (a.params.r as { w: number }).w = 99;
    const b = validateParams(s, {}, palette);
    expect(b.params.pts).toEqual([{ x: 1, y: 2 }]);
    expect(b.params.p).toEqual({ x: 5, y: 5 });
    expect(b.params.r).toEqual({ x: 0, y: 0, w: 1, h: 1 });
  });
  it("treats undefined palette slots as missing", () => {
    const s: ParamSchema = { c: { type: "color", default: "#ffffff", desc: "c" } };
    const slots = [palette[0], undefined, palette[2]];
    expect(validateParams(s, { c: "p1" }, slots).params.c).toEqual([1, 1, 1]);
    expect(validateParams(s, { c: "p2" }, slots).params.c).toEqual(palette[2]);
  });
});
