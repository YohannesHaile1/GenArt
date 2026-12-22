import type { DirectorEvent } from "../../../src/director/director";
import type { GenerationSettings, Stage, Usage } from "../../../src/shared/types";

export const FIXTURE_SETTINGS: GenerationSettings = {
  timeBudgetSec: 240, roundBudget: 6, usageBudgetTokens: 150_000, canvasSize: 256, exportSize: 1024,
  snapshotEvery: 5, model: "claude-sonnet-5-5", effort: "low", seed: 7,
};

const usage = (n: number): Usage => ({ inputTokens: n * 1000, outputTokens: n * 200, cacheReadTokens: 0, cacheWriteTokens: 0 });
const STAGE_BY_ROUND: Stage[] = ["interpret", "compose", "experiment", "experiment", "evolve", "refine"];

/** Recorded-style sequence for a 6-round piece (no bitmaps, no ended record). */
export function sixRoundEvents(): DirectorEvent[] {
  const out: DirectorEvent[] = [];
  let prev: Stage | null = null;
  STAGE_BY_ROUND.forEach((stage, i) => {
    const round = i + 1;
    if (stage !== prev) out.push({ type: "journal", entry: { t: round * 30_000, round, kind: "stage", from: prev, to: stage } });
    prev = stage;
    out.push({ type: "journal", entry: { t: round * 30_000, round, kind: "thought", stage, text: `Round ${round} thought.` } });
    out.push({
      type: "progress", stage, round, elapsedMs: round * 30_000, usage: usage(round), weightedUsage: round * 8000,
      usagePct: Math.round((round * 8000 * 100) / FIXTURE_SETTINGS.usageBudgetTokens), budgets: FIXTURE_SETTINGS,
    });
  });
  return out;
}
