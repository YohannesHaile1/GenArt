import { describe, expect, it } from "vitest";
import { validateTurn, type ValidationCtx } from "../../src/director/validate";
import type { TechniqueDef } from "../../src/shared/types";

const tech: TechniqueDef = { name: "ember-bloom", description: "d", params: ["color"], steps: [{ op: "shape", params: { color: "$color" } }] };
const ctx: ValidationCtx = { opNames: new Set(["shape", "sky_gradient"]), techniques: [tech] };
const ok = (r: ReturnType<typeof validateTurn>) => { if ("error" in r) throw new Error(r.error); return r; };
const base = { stage: "compose", thought: "t", ops: [] as unknown[] };

describe("validateTurn", () => {
  it("passes a valid full turn unchanged", () => {
    const turn = {
      stage: "compose", thought: "hello", palette: ["#112233", "#AABBCC"],
      ops: [{ op: "shape", region: { kind: "rect", rect: { x: 1, y: 2, w: 3, h: 4 }, feather: 5 }, params: { a: 1 }, opacity: 0.5, blend: "multiply", seedOffset: 3 },
        { op: "technique:ember-bloom", params: { color: "#fff" } }],
      defineTechniques: [{ name: "new-one", description: "d", params: ["c"], steps: [{ op: "shape", region: "$region", params: { c: "$c" }, opacity: 0.4 }] }],
      retireTechniques: ["old"], requestLook: true, changeDirection: { reason: "r" }, freshStart: { reason: "f" },
      finish: { verdict: { rating: 4, reason: "good" } },
    };
    const r = ok(validateTurn(structuredClone(turn), ctx));
    expect(r.skipped).toEqual([]);
    expect(r.turn).toEqual(turn);
  });
  it.each([[null], ["junk"], [[1]], [42], [undefined]])("non-object %j -> error", (v) => {
    expect(validateTurn(v, ctx)).toEqual({ error: "not an object" });
  });
  it("lowercases stage, rejects unknown", () => {
    expect(ok(validateTurn({ ...base, stage: " Compose " }, ctx)).turn.stage).toBe("compose");
    expect(validateTurn({ ...base, stage: "dance" }, ctx)).toEqual({ error: "bad stage" });
    expect(validateTurn({ ops: [] }, ctx)).toEqual({ error: "bad stage" });
  });
  it("coerces and truncates thought; missing thought/ops tolerated", () => {
    expect(ok(validateTurn({ ...base, thought: "x".repeat(500) }, ctx)).turn.thought).toHaveLength(240);
    expect(ok(validateTurn({ ...base, thought: 12 }, ctx)).turn.thought).toBe("12");
    const r = ok(validateTurn({ stage: "refine" }, ctx));
    expect(r.turn.thought).toBe("");
    expect(r.turn.ops).toEqual([]);
  });
  it("ops not an array becomes skipped", () => {
    const r = ok(validateTurn({ ...base, ops: "paint stuff" }, ctx));
    expect(r.turn.ops).toEqual([]);
    expect(r.skipped).toHaveLength(1);
  });
  it("drops invalid palette colors; whole palette if <2 remain", () => {
    const a = ok(validateTurn({ ...base, palette: ["#112233", "red", "#445566"] }, ctx));
    expect(a.turn.palette).toEqual(["#112233", "#445566"]);
    expect(a.skipped).toHaveLength(1);
    const b = ok(validateTurn({ ...base, palette: ["#112233", "nope"] }, ctx));
    expect(b.turn.palette).toBeUndefined();
    expect(b.skipped.some((s) => s.includes("palette ignored"))).toBe(true);
    expect(ok(validateTurn({ ...base, palette: "#112233" }, ctx)).turn.palette).toBeUndefined();
  });
  it("drops ops beyond 8 with one note", () => {
    const ops = Array.from({ length: 11 }, () => ({ op: "shape", params: {} }));
    const r = ok(validateTurn({ ...base, ops }, ctx));
    expect(r.turn.ops).toHaveLength(8);
    expect(r.skipped).toEqual(["3 ops dropped (max 8 per round)"]);
  });
  it("skips unknown ops; accepts technique only when known", () => {
    const r = ok(validateTurn({ ...base, ops: [
      { op: "zzz", params: {} }, { op: "technique:ember-bloom", params: {} }, { op: "technique:nope", params: {} }, { params: {} }, 5,
    ] }, ctx));
    expect(r.turn.ops.map((o) => o.op)).toEqual(["technique:ember-bloom"]);
    expect(r.skipped).toEqual(["unknown op: zzz", "unknown op: technique:nope", "unknown op: (missing)", "op 5: not an object"]);
  });
  it("tolerates missing params, rejects non-object params", () => {
    const r = ok(validateTurn({ ...base, ops: [{ op: "shape" }, { op: "shape", params: "x" }] }, ctx));
    expect(r.turn.ops).toEqual([{ op: "shape", params: {} }]);
    expect(r.skipped).toEqual(["shape: params is not an object"]);
  });
  it("coerces numeric strings and clamps opacity", () => {
    const r = ok(validateTurn({ ...base, ops: [{ op: "shape", params: {}, opacity: "0.5", seedOffset: "7", blend: "bogus",
      region: { kind: "rect", rect: { x: "10", y: "20", w: "30", h: "40" } } },
      { op: "shape", params: {}, opacity: 9 }] }, ctx));
    expect(r.turn.ops[0]).toEqual({ op: "shape", params: {}, opacity: 0.5, seedOffset: 7, region: { kind: "rect", rect: { x: 10, y: 20, w: 30, h: 40 } } });
    expect(r.turn.ops[1]?.opacity).toBe(1);
  });
  it("clamps out-of-range coordinates to [-10,110]", () => {
    const pts = [{ x: -50, y: 0 }, { x: 200, y: 50 }, { x: 50, y: 999 }];
    const r = ok(validateTurn({ ...base, ops: [
      { op: "shape", params: {}, region: { kind: "polygon", points: pts } },
      { op: "shape", params: {}, region: { kind: "ellipse", rect: { x: -80, y: 300, w: 20, h: 20 }, feather: 99 } }] }, ctx));
    expect(r.turn.ops[0]?.region).toEqual({ kind: "polygon", points: [{ x: -10, y: 0 }, { x: 110, y: 50 }, { x: 50, y: 110 }] });
    expect(r.turn.ops[1]?.region).toEqual({ kind: "ellipse", rect: { x: -10, y: 110, w: 20, h: 20 }, feather: 50 });
  });
  it("skips polygons with <3 or >40 points (incl. 200)", () => {
    const poly = (n: number) => ({ kind: "polygon", points: Array.from({ length: n }, (_, i) => ({ x: i, y: i })) });
    const r = ok(validateTurn({ ...base, ops: [2, 3, 40, 41, 200].map((n) => ({ op: "shape", params: {}, region: poly(n) })) }, ctx));
    expect(r.turn.ops).toHaveLength(2);
    expect(r.skipped).toEqual(["shape: polygon has 2 points (need 3-40)", "shape: polygon has 41 points (need 3-40)", "shape: polygon has 200 points (need 3-40)"]);
  });
  it("skips malformed regions", () => {
    const r = ok(validateTurn({ ...base, ops: [
      { op: "shape", params: {}, region: "all" }, { op: "shape", params: {}, region: { kind: "blob" } },
      { op: "shape", params: {}, region: { kind: "rect" } }, { op: "shape", params: {}, region: { kind: "polygon", points: [{ x: 1 }, { x: 2, y: 2 }, { x: 3, y: 3 }] } }] }, ctx));
    expect(r.turn.ops).toEqual([]);
    expect(r.skipped).toHaveLength(4);
  });
  describe("technique definitions", () => {
    const def = (o: Record<string, unknown>) => ({ name: "good-name", description: "d", params: [], steps: [{ op: "shape", params: {} }], ...o });
    const run = (d: unknown[]) => ok(validateTurn({ ...base, defineTechniques: d }, ctx));
    it("accepts valid", () => {
      expect(run([def({})]).turn.defineTechniques).toHaveLength(1);
    });
    it("rejects bad names", () => {
      for (const name of ["Bad", "1abc", "a_b", "x".repeat(33), "", 5]) {
        const r = run([def({ name })]);
        expect(r.turn.defineTechniques).toBeUndefined();
        expect(r.skipped[0]).toContain("bad name");
      }
      expect(run([def({ name: "x".repeat(32) })]).turn.defineTechniques).toHaveLength(1);
    });
    it("rejects >8 steps and empty steps", () => {
      const steps = Array.from({ length: 9 }, () => ({ op: "shape", params: {} }));
      expect(run([def({ steps })]).skipped[0]).toContain("too many steps");
      expect(run([def({ steps: [] })]).skipped[0]).toContain("no steps");
    });
    it("rejects unknown op refs and self-reference", () => {
      expect(run([def({ steps: [{ op: "nope", params: {} }] })]).skipped[0]).toContain("unknown op: nope");
      expect(run([def({ steps: [{ op: "technique:ghost", params: {} }] })]).skipped[0]).toContain("unknown technique: ghost");
      expect(run([def({ steps: [{ op: "technique:good-name", params: {} }] })]).skipped[0]).toContain("references itself");
    });
    it("allows reference to library technique, rejects depth > 3", () => {
      expect(run([def({ steps: [{ op: "technique:ember-bloom", params: {} }] })]).turn.defineTechniques).toHaveLength(1);
      const r = run([
        def({ name: "t1", steps: [{ op: "technique:ember-bloom", params: {} }] }),
        def({ name: "t2", steps: [{ op: "technique:t1", params: {} }] }),
        def({ name: "t3", steps: [{ op: "technique:t2", params: {} }] }),
      ]);
      expect(r.turn.defineTechniques?.map((d) => d.name)).toEqual(["t1", "t2"]);
      expect(r.skipped[0]).toContain("nesting too deep");
    });
    it("drops definitions beyond 4", () => {
      const r = run(Array.from({ length: 6 }, (_, i) => def({ name: `t${i}` })));
      expect(r.turn.defineTechniques).toHaveLength(4);
      expect(r.skipped).toHaveLength(1);
    });
  });
  it("rounds and clamps verdict rating; ignores bad verdict", () => {
    const f = (rating: unknown) => ok(validateTurn({ ...base, finish: { verdict: { rating, reason: "r" } } }, ctx));
    expect(f(3.6).turn.finish?.verdict.rating).toBe(4);
    expect(f(99).turn.finish?.verdict.rating).toBe(5);
    expect(f(-3).turn.finish?.verdict.rating).toBe(1);
    expect(f("2").turn.finish?.verdict.rating).toBe(2);
    const bad = f("great");
    expect(bad.turn.finish).toEqual({ verdict: { rating: 3, reason: "r" } });
    expect(bad.skipped).toEqual(["finish: rating missing, defaulted to 3"]);
  });
  it.each([
    [true, ""], [{}, ""], [{ verdict: { reason: "tired" } }, "tired"], ["done", ""],
  ])("keeps finish intent without rating: %j", (finish, reason) => {
    const r = ok(validateTurn({ ...base, finish }, ctx));
    expect(r.turn.finish).toEqual({ verdict: { rating: 3, reason } });
    expect(r.skipped).toEqual(["finish: rating missing, defaulted to 3"]);
  });
  it("notes palette truncation", () => {
    const palette = Array.from({ length: 10 }, (_, i) => `#00000${i}`);
    const r = ok(validateTurn({ ...base, palette }, ctx));
    expect(r.turn.palette).toHaveLength(8);
    expect(r.skipped).toHaveLength(1);
  });
  it("truncates direction reasons", () => {
    const r = ok(validateTurn({ ...base, changeDirection: { reason: "x".repeat(300) }, freshStart: "why" }, ctx));
    expect(r.turn.changeDirection?.reason).toHaveLength(160);
    expect(r.turn.freshStart).toEqual({ reason: "why" });
  });
  it("never throws on hostile input", () => {
    const evil = { get stage(): string { throw new Error("boom"); } };
    expect(validateTurn(evil, ctx)).toHaveProperty("error");
    expect(validateTurn(JSON.parse('{"stage":"compose","ops":[null,[],{"op":{}}],"palette":[null,1],"defineTechniques":[null,{"steps":5}]}'), ctx)).toHaveProperty("turn");
  });
});
