import type { Effort, GenerationSettings } from "../shared/types";
import { h } from "./dom";
import { fmtTokens } from "./format";

export type Editable = Omit<GenerationSettings, "seed">;

export function field(label: string, control: HTMLElement, value?: HTMLElement, hint?: string): HTMLElement {
  return h("label", { class: "field" }, h("span", { class: "field-label" }, label), h("span", { class: "field-control" }, control, value), hint ? h("small", { class: "hint" }, hint) : null);
}

export function range(min: number, max: number, step: number, get: () => number, set: (n: number) => void, show: (n: number) => string): [HTMLInputElement, HTMLElement] {
  const out = h("output", { class: "range-out" }, show(get()));
  const input = h("input", { type: "range", min, max, step, value: String(get()) });
  input.addEventListener("input", () => { set(Number(input.value)); out.textContent = show(get()); });
  return [input, out];
}

export function select<T extends string | number>(options: { value: T; label: string }[], get: () => T, set: (v: T) => void): HTMLSelectElement {
  const el = h("select", {}, ...options.map((o) => h("option", { value: String(o.value), selected: o.value === get() }, o.label)));
  el.addEventListener("change", () => { const o = options[el.selectedIndex]; if (o) set(o.value); });
  return el;
}

/** The per-piece generation controls, editing `cur` in place. `models` must be non-empty. */
export function generationControls(cur: Editable, models: string[]): HTMLElement[] {
  const [timeIn, timeOut] = range(180, 300, 30, () => cur.timeBudgetSec, (n) => { cur.timeBudgetSec = n; }, (n) => `${n / 60} min`);
  const [roundIn, roundOut] = range(5, 40, 1, () => cur.roundBudget, (n) => { cur.roundBudget = n; }, (n) => `${n} rounds`);
  const [useIn, useOut] = range(50_000, 400_000, 10_000, () => cur.usageBudgetTokens, (n) => { cur.usageBudgetTokens = n; }, (n) => `${fmtTokens(n)} tokens`);
  const [snapIn, snapOut] = range(2, 10, 1, () => cur.snapshotEvery, (n) => { cur.snapshotEvery = n; }, (n) => `every ${n} rounds`);
  return [
    field("Time budget", timeIn, timeOut),
    field("Rounds", roundIn, roundOut),
    field("Usage budget", useIn, useOut),
    field("Canvas size", select([{ value: 256 as 256 | 512, label: "256 px" }, { value: 512 as 256 | 512, label: "512 px" }], () => cur.canvasSize, (v) => { cur.canvasSize = v; })),
    field("Export size", select([{ value: 512 as 512 | 1024, label: "512 px" }, { value: 1024 as 512 | 1024, label: "1024 px" }], () => cur.exportSize, (v) => { cur.exportSize = v; })),
    field("Snapshots", snapIn, snapOut),
    field("Model", select(models.map((m) => ({ value: m, label: m })), () => cur.model, (v) => { cur.model = v; })),
    field("Effort", select<Effort>([{ value: "low", label: "Low" }, { value: "medium", label: "Medium" }, { value: "high", label: "High" }], () => cur.effort, (v) => { cur.effort = v; })),
  ];
}
