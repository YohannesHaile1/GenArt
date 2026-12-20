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
    expect(typeof (await c.summary()).meanLuma).toBe("number");
    await c.fresh({ color: "#ffffff" });
    const blob = await c.snapshot({ size: 64, format: "png" });
    expect(JSON.parse(await blob.text())).toEqual({ size: 64, format: "png" });
    c.dispose();
  });
  it("rejects before init", async () => {
    const c = new InProcessEngineClient();
    await expect(c.summary()).rejects.toThrow();
  });
});
