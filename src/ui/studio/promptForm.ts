import type { Effort, GenerationSettings } from "../../shared/types";
import { h } from "../dom";
import { fmtTokens } from "../format";
import { field } from "../settingsView";

function randomSeed(): number {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0] ?? 0;
}

export function createPromptForm(o: {
  defaults: GenerationSettings;
  models: string[];
  onSubmit(prompt: string, s: GenerationSettings): void;
}): { el: HTMLElement; setEnabled(b: boolean): void; setHelperReady(b: boolean): void } {
  const cur: GenerationSettings = { ...o.defaults };
  let enabled = true;
  let helperReady = true;

  const ta = h("textarea", { class: "prompt-input", rows: 3, placeholder: "Describe what you'd like the artist to paint…", "aria-label": "Prompt" });
  const paint = h("button", { type: "button", class: "btn primary", disabled: true }, "Paint");
  const hint = h("small", { class: "hint" }, "Ctrl/⌘+Enter to paint");

  const canSubmit = (): boolean => enabled && helperReady && ta.value.trim().length > 0;
  const sync = (): void => { paint.disabled = !canSubmit(); };
  const submit = (): void => {
    if (!canSubmit()) return;
    o.onSubmit(ta.value.trim(), { ...cur });
  };
  ta.addEventListener("input", sync);
  ta.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submit(); }
  });
  paint.addEventListener("click", submit);

  const range = (min: number, max: number, step: number, get: () => number, set: (n: number) => void, show: (n: number) => string): [HTMLInputElement, HTMLElement] => {
    const out = h("output", { class: "range-out" }, show(get()));
    const input = h("input", { type: "range", min, max, step, value: String(get()) });
    input.addEventListener("input", () => { set(Number(input.value)); out.textContent = show(get()); });
    return [input, out];
  };
  const select = <T extends string | number>(options: { value: T; label: string }[], get: () => T, set: (v: T) => void): HTMLSelectElement => {
    const el = h("select", {}, ...options.map((op) => h("option", { value: String(op.value), selected: op.value === get() }, op.label)));
    el.addEventListener("change", () => { const op = options[el.selectedIndex]; if (op) set(op.value); });
    return el;
  };

  const [timeIn, timeOut] = range(180, 300, 30, () => cur.timeBudgetSec, (n) => { cur.timeBudgetSec = n; }, (n) => `${n / 60} min`);
  const [roundIn, roundOut] = range(5, 40, 1, () => cur.roundBudget, (n) => { cur.roundBudget = n; }, (n) => `${n} rounds`);
  const [useIn, useOut] = range(50_000, 400_000, 10_000, () => cur.usageBudgetTokens, (n) => { cur.usageBudgetTokens = n; }, (n) => `${fmtTokens(n)} tokens`);
  const [snapIn, snapOut] = range(2, 10, 1, () => cur.snapshotEvery, (n) => { cur.snapshotEvery = n; }, (n) => `every ${n} rounds`);
  const models = o.models.includes(cur.model) ? o.models : [cur.model, ...o.models];

  const seed = h("input", { type: "number", class: "seed", min: 0, max: 4294967295, step: 1, value: String(cur.seed), "aria-label": "Seed" });
  seed.addEventListener("input", () => {
    const n = Math.floor(Number(seed.value));
    if (Number.isFinite(n)) cur.seed = Math.min(4294967295, Math.max(0, n));
  });
  const dice = h("button", { type: "button", class: "btn dice", title: "Random seed", "aria-label": "Random seed", on: {
    click: () => { cur.seed = randomSeed(); seed.value = String(cur.seed); },
  } }, "🎲");

  const details = h(
    "details",
    { class: "piece-settings" },
    h("summary", {}, "Settings for this piece"),
    field("Time budget", timeIn, timeOut),
    field("Rounds", roundIn, roundOut),
    field("Usage budget", useIn, useOut),
    field("Canvas size", select([{ value: 256 as 256 | 512, label: "256 px" }, { value: 512 as 256 | 512, label: "512 px" }], () => cur.canvasSize, (v) => { cur.canvasSize = v; })),
    field("Export size", select([{ value: 512 as 512 | 1024, label: "512 px" }, { value: 1024 as 512 | 1024, label: "1024 px" }], () => cur.exportSize, (v) => { cur.exportSize = v; })),
    field("Snapshots", snapIn, snapOut),
    field("Model", select(models.map((m) => ({ value: m, label: m })), () => cur.model, (v) => { cur.model = v; })),
    field("Effort", select<Effort>([{ value: "low", label: "Low" }, { value: "medium", label: "Medium" }, { value: "high", label: "High" }], () => cur.effort, (v) => { cur.effort = v; })),
    field("Seed", h("span", { class: "seed-row" }, seed, dice)),
  );

  const el = h("form", { class: "prompt-form", on: { submit: (e) => e.preventDefault() } }, ta, h("div", { class: "form-actions" }, paint, hint), details);
  return {
    el,
    setEnabled(b) {
      enabled = b;
      ta.disabled = !b;
      sync();
    },
    setHelperReady(b) {
      helperReady = b;
      sync();
    },
  };
}
