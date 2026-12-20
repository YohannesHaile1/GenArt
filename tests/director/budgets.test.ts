import { describe, expect, it } from "vitest";
import { Budgets, ZERO_USAGE, addUsage, weightedUsage } from "../../src/director/budgets";
import { FakeClock } from "../../src/director/clock";

const S = { timeBudgetSec: 240, roundBudget: 20, usageBudgetTokens: 150_000 };
const mk = (s = S) => { const clock = new FakeClock(); return { clock, b: new Budgets(s, clock) }; };

describe("usage", () => {
  it("weights usage", () => {
    expect(weightedUsage({ inputTokens: 1000, outputTokens: 500, cacheReadTokens: 10000, cacheWriteTokens: 2000 })).toBe(1000 + 500 + 1000 + 2500);
  });
  it("adds partials", () => {
    expect(addUsage(ZERO_USAGE, { inputTokens: 5 })).toEqual({ ...ZERO_USAGE, inputTokens: 5 });
  });
});

describe("Budgets", () => {
  it("excludes paused spans from active time", () => {
    const { clock, b } = mk();
    b.start(); clock.advance(10_000);
    b.pause(); clock.advance(50_000);
    b.resume(); clock.advance(5_000);
    expect(b.activeMs()).toBe(15_000);
    expect(b.timeLeftMs()).toBe(225_000);
  });
  it("final at 30s left", () => {
    const { clock, b } = mk();
    b.start(); clock.advance(209_999);
    expect(b.isFinal()).toBe(false);
    clock.advance(1);
    expect(b.isFinal()).toBe(true);
  });
  it("final at 1 round left", () => {
    const { b } = mk();
    for (let i = 0; i < 18; i++) b.completeRound();
    expect(b.isFinal()).toBe(false);
    b.completeRound();
    expect(b.isFinal()).toBe(true);
  });
  it("final at 85% usage", () => {
    const { b } = mk();
    b.add({ inputTokens: 127_000 });
    expect(b.isFinal()).toBe(false);
    b.add({ inputTokens: 500 });
    expect(b.usagePct()).toBeCloseTo(85);
    expect(b.isFinal()).toBe(true);
  });
  it("hardStop reasons", () => {
    const t = mk();
    expect(t.b.hardStop()).toBeNull();
    t.b.start(); t.clock.advance(240_000);
    expect(t.b.hardStop()).toBe("time");
    const r = mk();
    for (let i = 0; i < 20; i++) r.b.completeRound();
    expect(r.b.hardStop()).toBe("rounds");
    const u = mk();
    u.b.add({ outputTokens: 150_000 });
    expect(u.b.hardStop()).toBe("usage");
  });
  it("caps time budget at 300s", () => {
    const { clock, b } = mk({ ...S, timeBudgetSec: 400 });
    b.start();
    expect(b.timeLeftMs()).toBe(300_000);
    clock.advance(300_000);
    expect(b.hardStop()).toBe("time");
  });
});
