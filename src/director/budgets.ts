import type { Clock } from "./clock";
import type { EndReason, GenerationSettings, Usage } from "../shared/types";

export const ZERO_USAGE: Usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };

const HARD_CEILING_SEC = 300;
const FINAL_TIME_MS = 30_000;
const FINAL_USAGE_PCT = 85;

/** The one place the weighted-usage formula lives. */
export function weightedUsage(u: Usage): number {
  return u.inputTokens + u.outputTokens + 0.1 * u.cacheReadTokens + 1.25 * u.cacheWriteTokens;
}

export function addUsage(a: Usage, b: Partial<Usage>): Usage {
  return {
    inputTokens: a.inputTokens + (b.inputTokens ?? 0),
    outputTokens: a.outputTokens + (b.outputTokens ?? 0),
    cacheReadTokens: a.cacheReadTokens + (b.cacheReadTokens ?? 0),
    cacheWriteTokens: a.cacheWriteTokens + (b.cacheWriteTokens ?? 0),
  };
}

export class Budgets {
  roundsUsed = 0;
  usage: Usage = { ...ZERO_USAGE };
  private accumulated = 0;
  private runningSince: number | null = null;

  constructor(
    private readonly s: Pick<GenerationSettings, "timeBudgetSec" | "roundBudget" | "usageBudgetTokens">,
    private readonly clock: Clock,
  ) {}

  start(): void {
    if (this.runningSince === null) this.runningSince = this.clock.now();
  }

  pause(): void {
    if (this.runningSince !== null) {
      this.accumulated += this.clock.now() - this.runningSince;
      this.runningSince = null;
    }
  }

  resume(): void {
    this.start();
  }

  activeMs(): number {
    return this.accumulated + (this.runningSince !== null ? this.clock.now() - this.runningSince : 0);
  }

  completeRound(): void {
    this.roundsUsed++;
  }

  add(u: Partial<Usage>): void {
    this.usage = addUsage(this.usage, u);
  }

  usagePct(): number {
    return this.s.usageBudgetTokens > 0 ? (weightedUsage(this.usage) / this.s.usageBudgetTokens) * 100 : 100;
  }

  timeLeftMs(): number {
    return Math.min(this.s.timeBudgetSec, HARD_CEILING_SEC) * 1000 - this.activeMs();
  }

  isFinal(): boolean {
    return (
      this.timeLeftMs() <= FINAL_TIME_MS ||
      this.s.roundBudget - this.roundsUsed <= 1 ||
      this.usagePct() >= FINAL_USAGE_PCT
    );
  }

  hardStop(): EndReason | null {
    if (this.timeLeftMs() <= 0) return "time";
    if (this.roundsUsed >= this.s.roundBudget) return "rounds";
    if (this.usagePct() >= 100) return "usage";
    return null;
  }
}
