// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { fmtTime, fmtPct, fmtTokens, describeRegion } from "../../src/ui/format";
import type { Region } from "../../src/shared/types";

describe("format", () => {
  it.each([[130000, "2:10"], [0, "0:00"], [5000, "0:05"], [3_600_000, "60:00"], [-5, "0:00"]])("fmtTime %d", (ms, s) => {
    expect(fmtTime(ms)).toBe(s);
  });
  it.each([[31.4, "31%"], [0, "0%"], [99.5, "100%"]])("fmtPct %d", (p, s) => {
    expect(fmtPct(p)).toBe(s);
  });
  it.each([[152340, "152k"], [999, "999"], [1000, "1k"], [1_500_000, "1.5M"], [0, "0"]])("fmtTokens %d", (n, s) => {
    expect(fmtTokens(n)).toBe(s);
  });
  const rect = (x: number, y: number, w: number, h: number): Region => ({ kind: "rect", rect: { x, y, w, h } });
  it.each<[Region | undefined, string]>([
    [undefined, "whole canvas"],
    [{ kind: "all" }, "whole canvas"],
    [rect(0, 65, 100, 35), "lower third"],
    [rect(0, 0, 100, 35), "upper third"],
    [rect(0, 0, 100, 50), "upper half"],
    [rect(0, 50, 100, 50), "lower half"],
    [rect(0, 20, 40, 50), "left side"],
    [rect(55, 20, 40, 50), "right side"],
    [rect(30, 30, 40, 20), "around (50, 40)"],
    [{ kind: "polygon", points: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }] }, "outlined shape"],
    [{ kind: "ellipse", rect: { x: 30, y: 40, w: 40, h: 20 } }, "ellipse around (50, 50)"],
  ])("describeRegion %#", (r, s) => {
    expect(describeRegion(r)).toBe(s);
  });
});
