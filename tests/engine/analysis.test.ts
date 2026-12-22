import { describe as suite, expect, it } from "vitest";
import { summarize, describe } from "../../src/engine/analysis";
import { clearBuffer, createBuffer, type PixelBuffer } from "../../src/engine/buffer";
import { hexToLinear } from "../../src/shared/color";

function solid(hex: string, n = 128): PixelBuffer {
  const b = createBuffer(n, n);
  clearBuffer(b, hexToLinear(hex), 1);
  return b;
}
function leftRight(n = 128): PixelBuffer {
  const b = solid("#000000", n);
  const w = hexToLinear("#ffffff");
  for (let y = 0; y < n; y++) for (let x = n / 2; x < n; x++) {
    const i = (y * n + x) * 4;
    b.data[i] = w[0]; b.data[i + 1] = w[1]; b.data[i + 2] = w[2];
  }
  return b;
}

suite("summarize", () => {
  it("uniform grey", () => {
    const { summary: s } = summarize(solid("#808080"), null);
    expect(Math.abs(s.meanLuma - 0.6)).toBeLessThan(0.02);
    expect(s.contrast).toBeLessThan(0.001);
    expect(s.dominant[0]?.share).toBeGreaterThan(0.99);
    expect(s.emptiness).toBe(1);
    for (const row of s.grid) for (const c of row) expect(c.busy).toBeLessThan(0.01);
  });
  it("left black / right white", () => {
    const { summary: s } = summarize(leftRight(), null);
    expect(describe(s, false)).toContain("dark-left");
    expect(s.dominant).toHaveLength(2);
    for (const d of s.dominant) expect(Math.abs(d.share - 0.5)).toBeLessThan(0.02);
    for (const row of s.grid) {
      const mid = Math.min(row[1]!.busy, row[2]!.busy);
      expect(mid).toBeGreaterThan(Math.max(row[0]!.busy, row[3]!.busy));
    }
  });
  it("changedSinceLast", () => {
    const a = solid("#336699");
    const r1 = summarize(a, null);
    expect(r1.summary.changedSinceLast).toBe(0);
    const r2 = summarize(a, r1.cur64);
    expect(r2.summary.changedSinceLast).toBe(0);
    const r3 = summarize(leftRight(), r2.cur64);
    expect(r3.summary.changedSinceLast).toBeGreaterThan(0.05);
  });
  it("describe is compact and omits changed first time", () => {
    const first = summarize(leftRight(), null);
    const d = describe(first.summary, false);
    expect(d.length).toBeLessThanOrEqual(480);
    expect(d).not.toContain("changed");
    expect(d).not.toContain("\n");
    expect(d).toMatch(/^luma \.\d\d contrast \.\d\d \| dom #[0-9a-f]{6} \d+%/);
    const d2 = describe(summarize(solid("#000000"), first.cur64).summary, true);
    expect(d2).toContain("changed");
  });
  it("zero change still shows changed .00 when a baseline exists", () => {
    const r1 = summarize(solid("#336699"), null);
    const r2 = summarize(solid("#336699"), r1.cur64);
    expect(describe(r2.summary, true)).toMatch(/changed \.00$/);
  });
  it("is fast at 512", () => {
    const b = leftRight(512);
    summarize(b, null);
    const t = performance.now();
    summarize(b, null);
    expect(performance.now() - t).toBeLessThan(100);
  });
});
