import { describe, expect, it } from "vitest";
import { InProcessEngineClient } from "../../src/director/inProcessEngineClient";

describe("InProcessEngineClient", () => {
  it("init, runOps, summary, frames", async () => {
    const c = new InProcessEngineClient();
    const frames: unknown[] = [];
    c.onFrame((b) => frames.push(b));
    await c.init({ size: 256, seed: 3 });
    const r = await c.runOps({ round: 1, calls: [{ op: "fill", params: { color: "#336699" } }], palette: [], techniques: [] });
    expect(r.results[0]?.ok).toBe(true);
    expect(typeof r.summary.meanLuma).toBe("number");
    expect(frames).toEqual([null]);
    expect(typeof (await c.summary()).summary.meanLuma).toBe("number");
    await c.fresh({ color: "#ffffff" });
    const blob = await c.snapshot({ size: 64, format: "png" });
    expect(JSON.parse(await blob.text())).toEqual({ size: 64, format: "png" });
    c.dispose();
  });
  it("markLook advances the baseline; plain summary does not", async () => {
    const c = new InProcessEngineClient();
    await c.init({ size: 256, seed: 3 });
    expect((await c.summary()).hasBaseline).toBe(false);
    expect((await c.summary()).hasBaseline).toBe(false);
    expect((await c.summary({ markLook: true })).hasBaseline).toBe(false); // state before advancing
    await c.fresh({ color: "#ffffff" });
    const a = await c.summary();
    expect(a.hasBaseline).toBe(true);
    expect(a.summary.changedSinceLast).toBeGreaterThan(0.5);
    expect((await c.summary()).summary.changedSinceLast).toBe(a.summary.changedSinceLast);
    await c.summary({ markLook: true });
    expect((await c.summary()).summary.changedSinceLast).toBe(0);
  });
  it("rejects before init", async () => {
    const c = new InProcessEngineClient();
    await expect(c.summary()).rejects.toThrow();
  });
});
