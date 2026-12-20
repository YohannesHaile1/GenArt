import { describe, expect, it } from "vitest";
import { executeCall } from "../../src/engine/execute";
import { createBuffer, ScratchPool } from "../../src/engine/buffer";
import { registerOp } from "../../src/engine/registry";
import { createNoise } from "../../src/shared/noise";
import { createRng } from "../../src/shared/rng";
import { hexToLinear } from "../../src/shared/color";
import { hashBuf, meanRegion, runOp } from "./opHarness";

describe("executeCall", () => {
  it("fill respects a rect region: left half green, right half untouched", () => {
    const init = runOp("fill", { color: "#00ff00" }, { opacity: 0 }).buf;
    const { buf, result } = runOp("fill", { color: "#00ff00" }, { region: { kind: "rect", rect: { x: 0, y: 0, w: 50, h: 100 } } });
    expect(result.ok).toBe(true);
    const left = meanRegion(buf, 2, 2, 30, 62);
    expect(left[0]).toBeCloseTo(0, 5);
    expect(left[1]).toBeCloseTo(1, 5);
    expect(left[2]).toBeCloseTo(0, 5);
    const x = 50;
    for (let y = 0; y < 64; y++) {
      for (let k = 0; k < 4; k++) expect(buf.data[(y * 64 + x) * 4 + k]).toBe(init.data[(y * 64 + x) * 4 + k]);
    }
  });
  it("opacity 0 leaves the buffer unchanged", () => {
    const before = runOp("fill", {}, { opacity: 0 }).buf;
    const reference = runOp("fill", { color: "#ffffff" }, { opacity: 0 }).buf;
    expect(hashBuf(before)).toBe(hashBuf(reference));
    const full = runOp("fill", { color: "#ffffff" }).buf;
    expect(hashBuf(full)).not.toBe(hashBuf(reference));
  });
  it("reports unknown ops", () => {
    expect(runOp("x", {}).result).toMatchObject({ index: 0, ok: false, error: "unknown op: x" });
    expect(runOp("constructor", {}).result.ok).toBe(false);
  });
  it("turns a throwing op into an error result and leaves the buffer unchanged", () => {
    registerOp({
      name: "test_throw", family: "structure", summary: "throws", params: {}, cost: "low", mode: "paint",
      run: (ctx) => { ctx.layer.fill(1); throw new Error("kaboom"); },
    });
    const ref = runOp("fill", {}, { opacity: 0 }).buf;
    const { buf, result } = runOp("test_throw", {});
    expect(result).toMatchObject({ ok: false, error: "kaboom" });
    expect(hashBuf(buf)).toBe(hashBuf(ref));
  });
  it("param warnings do not fail the op", () => {
    const { result } = runOp("fill", { color: "#123456", bogus: 1 });
    expect(result.ok).toBe(true);
  });
  it("filter ops read the canvas and write a full-alpha layer", () => {
    registerOp({
      name: "test_invert", family: "expression", summary: "inverts", params: {}, cost: "low", mode: "filter",
      run: (ctx) => {
        const s = ctx.buf.data;
        for (let i = 0; i < s.length; i += 4) {
          ctx.layer[i] = 1 - (s[i] as number);
          ctx.layer[i + 1] = 1 - (s[i + 1] as number);
          ctx.layer[i + 2] = 1 - (s[i + 2] as number);
          ctx.layer[i + 3] = 1;
        }
      },
    });
    const before = runOp("fill", {}, { opacity: 0 }).buf;
    const { buf } = runOp("test_invert", {});
    expect(buf.data[0]).toBeCloseTo(1 - (before.data[0] as number), 5);
  });
  it("uses the spec default blend and ctx helpers", () => {
    registerOp({
      name: "test_defblend", family: "structure", summary: "d", params: {}, cost: "low", mode: "paint", defaultBlend: "multiply",
      run: (ctx) => {
        expect(ctx.px(100)).toBe(ctx.w);
        expect(ctx.temp(0).length).toBeGreaterThanOrEqual(ctx.w * ctx.h * 4);
        for (let i = 0; i < ctx.layer.length; i += 4) { ctx.layer[i] = 0.5; ctx.layer[i + 1] = 0.5; ctx.layer[i + 2] = 0.5; ctx.layer[i + 3] = 1; }
      },
    });
    const ref = runOp("fill", {}, { opacity: 0 }).buf;
    const { buf } = runOp("test_defblend", {});
    expect(buf.data[0]).toBeCloseTo((ref.data[0] as number) * 0.5, 5);
    const n = runOp("test_defblend", {}, { blend: "normal" }).buf;
    expect(n.data[0]).toBeCloseTo(0.5, 5);
  });
  it("sanitises opacity", () => {
    const buf = createBuffer(8, 8);
    const pool = new ScratchPool(8, 8);
    const env = { buf, pool, noiseFor: (r: ReturnType<typeof createRng>) => createNoise(r), palette: [hexToLinear("#ffffff")] };
    const r = executeCall(env, { op: "fill", params: { color: "#ffffff" }, opacity: Number.NaN }, 3, createRng(1));
    expect(r).toMatchObject({ index: 3, ok: true });
    expect(buf.data[0]).toBeCloseTo(1, 5);
  });
  it("fails with a clear error on an unusable region and leaves the canvas alone", () => {
    const ref = runOp("fill", {}, { opacity: 0 }).buf;
    const { buf, result } = runOp("fill", { color: "#ffffff" }, { region: { kind: "rect", rect: null } as never });
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/^invalid region: /);
    expect(hashBuf(buf)).toBe(hashBuf(ref));
  });
  it("coerces numeric-string region values instead of painting nothing", () => {
    const { buf, result } = runOp("fill", { color: "#ffffff" }, { region: { kind: "rect", rect: { x: "0", y: "0", w: "50", h: "100" } } as never });
    expect(result.ok).toBe(true);
    expect(meanRegion(buf, 2, 2, 30, 62)[0]).toBeCloseTo(1, 5);
  });
  it("accepts string opacity and treats infinite opacity as a clamp", () => {
    const ref = runOp("fill", {}, { opacity: 0 }).buf;
    const half = runOp("fill", { color: "#ffffff" }, { opacity: "0.5" as never }).buf;
    expect(half.data[0]).toBeCloseTo(((ref.data[0] as number) + 1) / 2, 5);
    expect(runOp("fill", { color: "#ffffff" }, { opacity: -Infinity }).buf.data[0]).toBe(ref.data[0]);
    expect(runOp("fill", { color: "#ffffff" }, { opacity: Infinity }).buf.data[0]).toBeCloseTo(1, 5);
  });
  it("reports a non-object call as invalid", () => {
    const buf = createBuffer(8, 8);
    const env = { buf, pool: new ScratchPool(8, 8), noiseFor: (r: ReturnType<typeof createRng>) => createNoise(r), palette: [] };
    expect(executeCall(env, null as never, 2, createRng(1))).toMatchObject({ index: 2, ok: false, error: "invalid call" });
  });
});
