import { DEFAULT_SETTINGS, type GenerationSettings } from "../shared/types";

type Editable = Omit<GenerationSettings, "seed">;

function num(v: unknown, min: number, max: number, step: number, fallback: number): number {
  if (typeof v !== "number" || !Number.isFinite(v)) return fallback;
  const snapped = Math.round((v - min) / step) * step + min;
  return Math.min(max, Math.max(min, snapped));
}

function oneOf<T extends string | number>(v: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.find((a) => a === v) ?? fallback;
}

/** Coerces untrusted stored settings into a valid, in-range value; bad fields fall back to defaults. */
export function sanitizeSettings(raw: unknown): Editable {
  const r: Record<string, unknown> = raw !== null && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const d = DEFAULT_SETTINGS;
  return {
    timeBudgetSec: num(r.timeBudgetSec, 180, 300, 30, d.timeBudgetSec),
    roundBudget: num(r.roundBudget, 5, 40, 1, d.roundBudget),
    usageBudgetTokens: num(r.usageBudgetTokens, 50_000, 400_000, 10_000, d.usageBudgetTokens),
    canvasSize: oneOf(r.canvasSize, [256, 512] as const, d.canvasSize),
    exportSize: oneOf(r.exportSize, [512, 1024] as const, d.exportSize),
    snapshotEvery: num(r.snapshotEvery, 2, 10, 1, d.snapshotEvery),
    model: typeof r.model === "string" && r.model.trim() !== "" ? r.model : d.model,
    effort: oneOf(r.effort, ["low", "medium", "high"] as const, d.effort),
  };
}
