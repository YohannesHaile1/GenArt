// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { createHeader } from "../../src/ui/studio/header";
import { sixRoundEvents, FIXTURE_SETTINGS } from "./fixtures/directorEvents";

type P = Parameters<ReturnType<typeof createHeader>["update"]>[0];
const prog = (round: number, elapsedMs: number, usagePct: number): P => ({
  type: "progress", stage: "compose", round, elapsedMs, usagePct, weightedUsage: 0,
  usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
  budgets: { ...FIXTURE_SETTINGS, roundBudget: 20, timeBudgetSec: 240 },
});

describe("header", () => {
  it("formats progress", () => {
    const hd = createHeader(() => {});
    hd.update(prog(14, 130_000, 31));
    expect(hd.el.querySelector(".hdr-text")?.textContent).toBe("round 14/20 · 2:10 / 4:00 · usage ▮▮▯▯ 31%");
  });
  it("handles 0% and 100%", () => {
    const hd = createHeader(() => {});
    hd.update(prog(1, 0, 0));
    expect(hd.el.textContent).toContain("▯▯▯▯ 0%");
    hd.update(prog(1, 0, 100));
    expect(hd.el.textContent).toContain("▮▮▮▮ 100%");
    hd.update(prog(1, 0, 140));
    expect(hd.el.textContent).toContain("▮▮▮▮");
  });
  it("accepts fixture progress events", () => {
    const hd = createHeader(() => {});
    for (const e of sixRoundEvents()) if (e.type === "progress") hd.update(e);
    expect(hd.el.textContent).toContain("round 6/6");
  });
  it("stop button calls onStop immediately and follows running state", () => {
    const stop = vi.fn();
    const hd = createHeader(stop);
    const btn = hd.el.querySelector<HTMLButtonElement>("button")!;
    expect(btn.hidden).toBe(true);
    hd.setRunning(true);
    expect(btn.hidden).toBe(false);
    btn.click();
    expect(stop).toHaveBeenCalledTimes(1);
    hd.setRunning(false);
    expect(btn.hidden).toBe(true);
  });
});
