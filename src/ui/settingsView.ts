import type { ArtistBackend, HealthStatus } from "../director/backend";
import { DEFAULT_SETTINGS, type Effort, type GenerationSettings } from "../shared/types";
import { clear, h } from "./dom";
import { fmtTokens } from "./format";

export interface SettingsDeps {
  settings: { load(): Promise<GenerationSettings>; save(s: Omit<GenerationSettings, "seed">): Promise<void> };
  backend: Pick<ArtistBackend, "health">;
}

type Editable = Omit<GenerationSettings, "seed">;

function fmtBytes(n: number): string {
  if (n >= 1024 ** 3) return `${Math.round((n / 1024 ** 3) * 10) / 10} GB`;
  return `${Math.max(0, Math.round(n / 1024 ** 2))} MB`;
}

function field(label: string, control: HTMLElement, value?: HTMLElement, hint?: string): HTMLElement {
  return h("label", { class: "field" }, h("span", { class: "field-label" }, label), h("span", { class: "field-control" }, control, value), hint ? h("small", { class: "hint" }, hint) : null);
}

export function renderSettings(root: HTMLElement, deps: SettingsDeps): void {
  clear(root);
  const form = h("form", { class: "panel settings-form" });
  const helperPanel = h("section", { class: "panel" }, h("h2", {}, "Helper"), h("p", { class: "muted" }, "Checking..."));
  const storagePanel = h("section", { class: "panel" }, h("h2", {}, "Storage"), h("p", { class: "muted" }, "Checking..."));
  root.append(h("h1", { class: "view-title" }, "Settings"), form, helperPanel, storagePanel);

  void (async () => {
    const [loaded, health] = await Promise.all([
      deps.settings.load().catch(() => ({ ...DEFAULT_SETTINGS, seed: 0 }) as GenerationSettings),
      deps.backend.health().catch((): HealthStatus => ({ ok: false, loggedIn: false, authMode: "unknown", models: [] })),
    ]);
    const cur: Editable = {
      timeBudgetSec: loaded.timeBudgetSec, roundBudget: loaded.roundBudget, usageBudgetTokens: loaded.usageBudgetTokens,
      canvasSize: loaded.canvasSize, exportSize: loaded.exportSize, snapshotEvery: loaded.snapshotEvery,
      model: loaded.model, effort: loaded.effort,
    };

    const range = (min: number, max: number, step: number, get: () => number, set: (n: number) => void, show: (n: number) => string): [HTMLInputElement, HTMLElement] => {
      const out = h("output", { class: "range-out" }, show(get()));
      const input = h("input", { type: "range", min, max, step, value: String(get()) });
      input.addEventListener("input", () => { set(Number(input.value)); out.textContent = show(get()); });
      return [input, out];
    };
    const select = <T extends string | number>(options: { value: T; label: string }[], get: () => T, set: (v: T) => void): HTMLSelectElement => {
      const el = h("select", {}, ...options.map((o) => h("option", { value: String(o.value), selected: o.value === get() }, o.label)));
      el.addEventListener("change", () => { const o = options[el.selectedIndex]; if (o) set(o.value); });
      return el;
    };

    const [timeIn, timeOut] = range(180, 300, 30, () => cur.timeBudgetSec, (n) => { cur.timeBudgetSec = n; }, (n) => `${n / 60} min`);
    const [roundIn, roundOut] = range(5, 40, 1, () => cur.roundBudget, (n) => { cur.roundBudget = n; }, (n) => `${n} rounds`);
    const [useIn, useOut] = range(50_000, 400_000, 10_000, () => cur.usageBudgetTokens, (n) => { cur.usageBudgetTokens = n; }, (n) => `${fmtTokens(n)} tokens`);
    const [snapIn, snapOut] = range(2, 10, 1, () => cur.snapshotEvery, (n) => { cur.snapshotEvery = n; }, (n) => `every ${n} rounds`);
    const models = health.models.includes(cur.model) || health.models.length === 0 ? health.models : [cur.model, ...health.models];
    const modelList = models.length ? models : [cur.model];
    const status = h("span", { class: "save-status", role: "status" });
    const save = h("button", { type: "submit", class: "btn primary" }, "Save");

    form.append(
      h("h2", {}, "Defaults for new pieces"),
      field("Time budget", timeIn, timeOut),
      field("Rounds", roundIn, roundOut),
      field("Usage budget", useIn, useOut),
      field("Canvas size", select([{ value: 256 as 256 | 512, label: "256 px" }, { value: 512 as 256 | 512, label: "512 px" }], () => cur.canvasSize, (v) => { cur.canvasSize = v; })),
      field("Export size", select([{ value: 512 as 512 | 1024, label: "512 px" }, { value: 1024 as 512 | 1024, label: "1024 px" }], () => cur.exportSize, (v) => { cur.exportSize = v; })),
      field("Snapshots", snapIn, snapOut),
      field("Model", select(modelList.map((m) => ({ value: m, label: m })), () => cur.model, (v) => { cur.model = v; })),
      field("Effort", select<Effort>([{ value: "low", label: "Low" }, { value: "medium", label: "Medium" }, { value: "high", label: "High" }], () => cur.effort, (v) => { cur.effort = v; })),
      h("div", { class: "form-actions" }, save, status),
    );
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      save.disabled = true;
      deps.settings.save({ ...cur }).then(
        () => { status.textContent = "Saved"; },
        (err: unknown) => { status.textContent = `Could not save: ${err instanceof Error ? err.message : String(err)}`; },
      ).finally(() => { save.disabled = false; });
    });

    clear(helperPanel);
    helperPanel.append(
      h("h2", {}, "Helper"),
      h("p", { class: "muted" }, health.ok ? (health.loggedIn ? "Running and logged in." : "Running, but not logged in.") : "Not running. Start it with npm run studio."),
      ...(health.loggedIn ? [] : [h("p", { class: "muted" }, "To log in, run claude in a terminal and sign in, then reload this page.")]),
      h("pre", { class: "code" }, JSON.stringify(health, null, 2)),
    );

    clear(storagePanel);
    storagePanel.append(h("h2", {}, "Storage"));
    const est = typeof navigator !== "undefined" ? await navigator.storage?.estimate?.().catch(() => undefined) : undefined;
    storagePanel.append(h("p", { class: "muted" }, est?.usage !== undefined && est.quota !== undefined ? `Using ${fmtBytes(est.usage)} of ${fmtBytes(est.quota)}` : "Storage estimate unavailable."));
  })();
}
