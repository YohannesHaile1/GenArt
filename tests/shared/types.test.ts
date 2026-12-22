import { describe, it, expect } from "vitest";
import { DEFAULT_SETTINGS, STAGES } from "../../src/shared/types";
describe("shared types", () => {
  it("defaults match spec", () => {
    expect(DEFAULT_SETTINGS).toMatchObject({ timeBudgetSec: 240, roundBudget: 20, usageBudgetTokens: 150_000, canvasSize: 256, exportSize: 1024, snapshotEvery: 5, model: "claude-sonnet-5-5", effort: "medium" }); // effort low → medium in P7-T2 live tuning
  });
  it("has five stages in order", () => {
    expect(STAGES).toEqual(["interpret", "compose", "experiment", "evolve", "refine"]);
  });
});
