import type { ArtistBackend, HealthStatus } from "../director/backend";
import { sanitizeSettings } from "./settingsSanitize";
import { DEFAULT_SETTINGS, type GenerationSettings } from "../shared/types";
import { generationControls, type Editable } from "./controls";
import { clear, h } from "./dom";

export interface SettingsDeps {
  settings: { load(): Promise<GenerationSettings>; save(s: Omit<GenerationSettings, "seed">): Promise<void> };
  backend: Pick<ArtistBackend, "health">;
}

function fmtBytes(n: number): string {
  if (n >= 1024 ** 3) return `${Math.round((n / 1024 ** 3) * 10) / 10} GB`;
  return `${Math.max(0, Math.round(n / 1024 ** 2))} MB`;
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
    const cur: Editable = sanitizeSettings(loaded);

    const models = health.models.includes(cur.model) || health.models.length === 0 ? health.models : [cur.model, ...health.models];
    const modelList = models.length ? models : [cur.model];
    const status = h("span", { class: "save-status", role: "status" });
    const save = h("button", { type: "submit", class: "btn primary" }, "Save");

    form.append(
      h("h2", {}, "Defaults for new pieces"),
      ...generationControls(cur, modelList),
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
