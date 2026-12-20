import type { ArtistBackend, HealthStatus } from "../director/backend";
import { DEFAULT_SETTINGS, type GenerationSettings } from "../shared/types";
import { h } from "./dom";
import { startRouter, type Route } from "./router";
import { renderSettings, type SettingsDeps } from "./settingsView";
import { mountShell } from "./shell";

// Interim wiring until AppServices (P5-T3) exists: health from the helper, settings in localStorage.
const backend: Pick<ArtistBackend, "health"> = {
  async health(): Promise<HealthStatus> {
    try {
      const res = await fetch("/api/health");
      if (!res.ok) throw new Error(String(res.status));
      return (await res.json()) as HealthStatus;
    } catch {
      return { ok: false, loggedIn: false, authMode: "unknown", models: [] };
    }
  },
};

const SETTINGS_KEY = "pixel-artist.settings";
const settings: SettingsDeps["settings"] = {
  async load() {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      return { ...DEFAULT_SETTINGS, seed: 0, ...(raw ? (JSON.parse(raw) as Partial<GenerationSettings>) : {}) };
    } catch {
      return { ...DEFAULT_SETTINGS, seed: 0 };
    }
  },
  async save(s) {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  },
};

function placeholder(title: string, note: string): HTMLElement {
  return h("div", {}, h("h1", { class: "view-title" }, title), h("p", { class: "placeholder" }, note));
}

const app = document.querySelector<HTMLDivElement>("#app");
if (app) {
  const shell = mountShell(app, backend);
  startRouter((route: Route) => {
    shell.setActive(route);
    switch (route.name) {
      case "settings": renderSettings(shell.main, { settings, backend }); break;
      case "studio": shell.main.replaceChildren(placeholder("Studio", "Coming in P6-T2.")); break;
      case "gallery": shell.main.replaceChildren(placeholder("Gallery", "Coming in P6-T4.")); break;
      case "piece": shell.main.replaceChildren(placeholder("Piece", "Coming in P6-T4.")); break;
      case "memory": shell.main.replaceChildren(placeholder("Memory", "Coming in P6-T4.")); break;
    }
  });
}
