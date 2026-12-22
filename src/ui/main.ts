import { createServices, type AppServices } from "../app/services";
import { h } from "./dom";
import { startRouter, type Route } from "./router";
import { renderSettings } from "./settingsView";
import { disposeGallery, renderGallery } from "./galleryView";
import { disposeMemory, renderMemory } from "./memoryView";
import { disposePiece, renderPiece } from "./pieceView";
import { mountShell } from "./shell";
import { installPageHideStop } from "./studio/activeRun";
import { mountStudio } from "./studio/studioView";

function showError(root: HTMLElement, e: unknown): void {
  root.replaceChildren(h("p", { class: "studio-notice", role: "alert" }, `Something went wrong: ${e instanceof Error ? e.message : String(e)}`));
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

  installPageHideStop();
  const shell = mountShell(app, services.backend);
  let view: { dispose(): void } | null = null;
  startRouter((route: Route) => {
    view?.dispose();
    view = null;
    shell.setActive(route);
    switch (route.name) {
      case "settings": renderSettings(shell.main, { settings: services.settings, backend: services.backend }); break;
      case "studio": view = mountStudio(shell.main, services, route.rerun ? { rerun: route.rerun } : {}); break;
      case "gallery": {
        const root = shell.main;
        view = { dispose: () => disposeGallery(root) };
        void renderGallery(root, services).catch((e: unknown) => showError(root, e));
        break;
      }
      case "piece": {
        const root = shell.main;
        view = { dispose: () => disposePiece(root) };
        void renderPiece(root, services, route.id).catch((e: unknown) => showError(root, e));
        break;
      }
      case "memory": {
        const root = shell.main;
        view = { dispose: () => disposeMemory(root) };
        void renderMemory(root, services).catch((e: unknown) => showError(root, e));
        break;
      }
    }
  });
}

const app = document.querySelector<HTMLDivElement>("#app");
if (app) void boot(app);
