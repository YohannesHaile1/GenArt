// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import type { DirectorEvent } from "../../src/director/director";
import { weightedUsage } from "../../src/director/budgets";
import { createDebugPanel } from "../../src/ui/debugPanel";
import { FIXTURE_SETTINGS } from "./fixtures/directorEvents";

const usage = { inputTokens: 1000, outputTokens: 200, cacheReadTokens: 5000, cacheWriteTokens: 40 };
const dbg = (round: number): DirectorEvent => ({ type: "debug", round, aiMs: 1234, engineMs: 56, usage });
const prog = (round: number, elapsedMs: number): DirectorEvent => ({
  type: "progress", stage: "compose", round, elapsedMs, usage, weightedUsage: weightedUsage(usage), usagePct: 10, budgets: FIXTURE_SETTINGS,
});
const rows = (el: HTMLElement) => [...el.querySelectorAll("tbody tr")].map((tr) => [...tr.querySelectorAll("td")].map((td) => td.textContent));

describe("debug panel", () => {
  it("adds a row per debug event, newest last, with numbers", () => {
    const p = createDebugPanel();
    p.onEvent(dbg(1));
    p.onEvent(dbg(2));
    const r = rows(p.el);
    expect(r).toHaveLength(2);
    expect(r[0]![0]).toBe("1");
    expect(r[1]![0]).toBe("2");
    const text = r[0]!.join("|");
    for (const n of ["1234", "56", "1000", "200", "5000", "40"]) expect(text).toContain(n);
    expect(text).toContain(String(Math.round(weightedUsage(usage))));
  });
  it("shows cumulative active time from progress events", () => {
    const p = createDebugPanel();
    p.onEvent(dbg(1));
    p.onEvent(prog(1, 12_300));
    expect(p.el.textContent).toContain("12.3");
    expect(rows(p.el)[0]!.join("|")).toContain("12.3");
  });
  it("shows per-round and cumulative weighted usage", () => {
    const p = createDebugPanel();
    p.onEvent(dbg(1));
    p.onEvent({ ...(prog(1, 1000) as Extract<DirectorEvent, { type: "progress" }>), weightedUsage: 4321 });
    const heads = [...p.el.querySelectorAll("th")].map((th) => th.textContent);
    expect(heads).toContain("weighted (round)");
    expect(heads).toContain("weighted (total)");
    expect(rows(p.el)[0]!.join("|")).toContain("4321");
  });
  it("reset clears rows", () => {
    const p = createDebugPanel();
    p.onEvent(dbg(1));
    p.reset();
    expect(rows(p.el)).toHaveLength(0);
  });
  it("renders text as text, not HTML", () => {
    const p = createDebugPanel();
    p.onEvent({ type: "debug", round: 1, aiMs: 1, engineMs: 1, usage });
    expect(p.el.querySelector("script")).toBeNull();
  });
});
