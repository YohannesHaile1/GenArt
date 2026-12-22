import type { GenerationSettings } from "../../shared/types";
import { field, generationControls } from "../controls";
import { h } from "../dom";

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
  let seedTouched = false;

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

  const models = o.models.includes(cur.model) ? o.models : [cur.model, ...o.models];

  const seed = h("input", { type: "number", class: "seed", min: 0, max: 4294967295, step: 1, value: String(cur.seed), "aria-label": "Seed" });
  seed.addEventListener("input", () => {
    seedTouched = true;
    const n = Math.floor(Number(seed.value));
    if (Number.isFinite(n)) cur.seed = Math.min(4294967295, Math.max(0, n));
  });
  const dice = h("button", { type: "button", class: "btn dice", title: "Random seed", "aria-label": "Random seed", on: {
    click: () => { seedTouched = true; cur.seed = randomSeed(); seed.value = String(cur.seed); },
  } }, "🎲");

  const details = h(
    "details",
    { class: "piece-settings" },
    h("summary", {}, "Settings for this piece"),
    ...generationControls(cur, models),
    field("Seed", h("span", { class: "seed-row" }, seed, dice)),
  );

  const el = h("form", { class: "prompt-form", on: { submit: (e) => e.preventDefault() } }, ta, h("div", { class: "form-actions" }, paint, hint), details);
  return {
    el,
    setEnabled(b) {
      // a new piece after one ended gets a fresh random seed unless the user chose one
      if (b && !enabled && !seedTouched) { cur.seed = randomSeed(); seed.value = String(cur.seed); }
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
