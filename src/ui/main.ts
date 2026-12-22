import { createServices, type AppServices } from "../app/services";
import { h } from "./dom";
import { startRouter, type Route } from "./router";
import { renderSettings } from "./settingsView";
import { mountShell } from "./shell";
import { mountStudio } from "./studio/studioView";

function placeholder(title: string, note: string): HTMLElement {
  return h("div", {}, h("h1", { class: "view-title" }, title), h("p", { class: "placeholder" }, note));
}

async function boot(app: HTMLElement): Promise<void> {
  let services: AppServices;
  try {
    services = await createServices();
  } catch (e) {
    app.replaceChildren(h("p", { class: "studio-notice", role: "alert" }, `Could not open local storage: ${e instanceof Error ? e.message : String(e)}`));
    return;
  }
  // Pieces left "in progress" by a closed tab become interrupted records.
  await services.pieces.recoverInterrupted().catch((e: unknown) => console.warn("recoverInterrupted failed", e));

  const shell = mountShell(app, services.backend);
  let view: { dispose(): void } | null = null;
  startRouter((route: Route) => {
    view?.dispose();
    view = null;
    shell.setActive(route);
    switch (route.name) {
      case "settings": renderSettings(shell.main, { settings: services.settings, backend: services.backend }); break;
      case "studio": view = mountStudio(shell.main, services, route.rerun ? { rerun: route.rerun } : {}); break;
      case "gallery": shell.main.replaceChildren(placeholder("Gallery", "Coming in P6-T4.")); break;
      case "piece": shell.main.replaceChildren(placeholder("Piece", "Coming in P6-T4.")); break;
      case "memory": shell.main.replaceChildren(placeholder("Memory", "Coming in P6-T4.")); break;
    }
  });
}

const app = document.querySelector<HTMLDivElement>("#app");
if (app) void boot(app);
