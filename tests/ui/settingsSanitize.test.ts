import { describe, it, expect } from "vitest";
import { sanitizeSettings } from "../../src/ui/settingsSanitize";
import { DEFAULT_SETTINGS } from "../../src/shared/types";

describe("sanitizeSettings", () => {
  it.each([null, undefined, "x", 5, [], true])("non-object %s gives defaults", (raw) => {
    expect(sanitizeSettings(raw)).toEqual(DEFAULT_SETTINGS);
  });
  it("keeps valid values", () => {
    const v = { timeBudgetSec: 210, roundBudget: 12, usageBudgetTokens: 200000, canvasSize: 512, exportSize: 512, snapshotEvery: 3, model: "m", effort: "high" };
    expect(sanitizeSettings(v)).toEqual(v);
  });
  it("clamps and snaps", () => {
    const s = sanitizeSettings({ timeBudgetSec: 9999, roundBudget: 1000, usageBudgetTokens: 1, snapshotEvery: 99 });
    expect(s.timeBudgetSec).toBe(300);
    expect(s.roundBudget).toBe(40);
    expect(s.usageBudgetTokens).toBe(50000);
    expect(s.snapshotEvery).toBe(10);
    expect(sanitizeSettings({ timeBudgetSec: 200 }).timeBudgetSec).toBe(210);
    expect(sanitizeSettings({ timeBudgetSec: 10 }).timeBudgetSec).toBe(180);
    expect(sanitizeSettings({ roundBudget: 7.6 }).roundBudget).toBe(8);
  });
  it("rejects non-finite and non-number values", () => {
    const s = sanitizeSettings({ timeBudgetSec: NaN, roundBudget: "abc", usageBudgetTokens: null, snapshotEvery: Infinity });
    expect(s).toEqual(DEFAULT_SETTINGS);
  });
  it("enum-checks and model-checks", () => {
    const s = sanitizeSettings({ canvasSize: 300, exportSize: "1024", effort: "max", model: "" });
    expect(s.canvasSize).toBe(DEFAULT_SETTINGS.canvasSize);
    expect(s.exportSize).toBe(DEFAULT_SETTINGS.exportSize);
    expect(s.effort).toBe(DEFAULT_SETTINGS.effort);
    expect(s.model).toBe(DEFAULT_SETTINGS.model);
    expect(sanitizeSettings({ model: 5 }).model).toBe(DEFAULT_SETTINGS.model);
  });
  it("handles partial objects", () => {
    expect(sanitizeSettings({ effort: "medium" })).toEqual({ ...DEFAULT_SETTINGS, effort: "medium" });
  });
});
