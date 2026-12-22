import { describe, expect, it } from "vitest";
import { listOps } from "../../src/engine/registry";
import "../../src/engine/ops";
import { defaultInit, hashBuf, runOp } from "./opHarness";
import { createBuffer } from "../../src/engine/buffer";

const SIZE = 64;
const initHash = (() => { const b = createBuffer(SIZE, SIZE); defaultInit(b); return hashBuf(b); })();
const ops = listOps().filter((o) => !o.name.startsWith("test_"));

describe("op contract (every registered op)", () => {
  it("registers at least fill", () => {
    expect(ops.map((o) => o.name)).toContain("fill");
  });
  for (const spec of ops) {
    describe(spec.name, () => {
      it("runs with default params, finite output within [0,1]", () => {
        const { buf, result } = runOp(spec.name, {}, { size: SIZE });
        expect(result.error).toBeUndefined();
        expect(result.ok).toBe(true);
        for (const v of buf.data) {
          expect(Number.isFinite(v)).toBe(true);
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThanOrEqual(1);
        }
      });
      it("is deterministic for a seed", () => {
        expect(hashBuf(runOp(spec.name, {}, { size: SIZE, seed: 5 }).buf)).toBe(hashBuf(runOp(spec.name, {}, { size: SIZE, seed: 5 }).buf));
      });
      it("leaves pixels outside a hard rect region unchanged", () => {
        const init = createBuffer(SIZE, SIZE);
        defaultInit(init);
        const { buf } = runOp(spec.name, {}, { size: SIZE, region: { kind: "rect", rect: { x: 0, y: 0, w: 50, h: 100 } } });
        for (let y = 0; y < SIZE; y++) {
          for (let x = 34; x < SIZE; x++) {
            for (let k = 0; k < 4; k++) expect(buf.data[(y * SIZE + x) * 4 + k]).toBe(init.data[(y * SIZE + x) * 4 + k]);
          }
        }
      });
      it("opacity 0 leaves the canvas unchanged", () => {
        expect(hashBuf(runOp(spec.name, {}, { size: SIZE, opacity: 0 }).buf)).toBe(initHash);
      });
      it("has a short summary and described params", () => {
        expect(spec.summary.length).toBeLessThanOrEqual(120);
        expect(spec.summary.length).toBeGreaterThan(0);
        for (const [k, p] of Object.entries(spec.params)) expect(p.desc, `${spec.name}.${k}`).toBeTruthy();
      });
    });
  }
});
