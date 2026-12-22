import { triggerDownload, type AppServices } from "../../app/services";
import type { DirectorEvent, PieceHandle } from "../../director/director";
import { DEFAULT_SETTINGS, type GenerationSettings } from "../../shared/types";
import { createCanvasView } from "../canvasView";
import { h } from "../dom";
import { go } from "../router";
import { createDebugPanel } from "../debugPanel";
import { createFilmstrip } from "./filmstrip";
import { showFinished } from "./finishedPanel";
import { createHeader } from "./header";
import { createJournalView } from "./journalView";
import { showLightbox } from "./lightbox";
import { showPaused } from "./pausedOverlay";
import { createPromptForm } from "./promptForm";
import { createStageMeter } from "./stageMeter";

const HEALTH_POLL_MS = 15000;
const EVENT_TYPES = ["journal", "thought_delta", "progress", "frame", "paused", "canvas", "ended", "debug"] as const;

/** `?debug` in the query string or in the hash's query part turns the debug panel on. */
function debugEnabled(): boolean {
  const q = (s: string): boolean => new URLSearchParams(s.startsWith("?") ? s : `?${s}`).has("debug");
  const hash = location.hash.includes("?") ? location.hash.slice(location.hash.indexOf("?")) : "";
  return q(location.search) || q(hash);
}

export function mountStudio(root: HTMLElement, services: AppServices, opts: { rerun?: string } = {}): { dispose(): void } {
  let disposed = false;
  let handle: PieceHandle | null = null;
  let detach: (() => void) | null = null;
  let form: ReturnType<typeof createPromptForm> | null = null;
  let helperReady = false;
  let removePaused: (() => void) | null = null;
  let removeFinished: (() => void) | null = null;
  let journal = createJournalView();
  let filmstrip = createFilmstrip((blob, label) => showLightbox(blob, label));

  const header = createHeader(() => handle?.stop());
  const meter = createStageMeter();
  const notice = h("p", { class: "studio-notice muted", role: "status" });
  const canvasHost = h("div", { class: "canvas-wrap" });
  const formHost = h("div", { class: "form-host" }, h("p", { class: "muted" }, "Loading…"));
  const journalHost = h("div", { class: "journal" }, journal.el);
  const filmHost = h("div", { class: "filmstrip" }, filmstrip.el);
  const overlayHost = h("div", { class: "overlay-host" });
  const canvas = createCanvasView(canvasHost, 512);
  const debug = debugEnabled() ? createDebugPanel() : null;
  const layout = h(
    "div",
    { class: "studio" },
    h("div", { class: "studio-top" }, meter.el, header.el),
    h("div", { class: "studio-canvas" }, canvasHost, overlayHost, notice),
    h("div", { class: "studio-side" }, formHost, journalHost),
    filmHost,
    debug?.el,
  );
  root.replaceChildren(layout);

  const clearOverlays = (): void => {
    removePaused?.();
    removePaused = null;
    removeFinished?.();
    removeFinished = null;
  };

  const resetPanels = (): void => {
    clearOverlays();
    debug?.reset();
    journal.dispose();
    filmstrip.dispose();
    journal = createJournalView();
    filmstrip = createFilmstrip((blob, label) => showLightbox(blob, label));
    journalHost.replaceChildren(journal.el);
    filmHost.replaceChildren(filmstrip.el);
  };

  const onEvent = (ev: DirectorEvent): void => {
    if (disposed) return;
    debug?.onEvent(ev);
    switch (ev.type) {
      case "canvas": canvas.draw(ev.bitmap); break;
      case "progress": header.update(ev); meter.set(ev.stage); break;
      case "journal":
        journal.add(ev.entry);
        if (ev.entry.kind === "stage") meter.set(ev.entry.to);
        break;
      case "thought_delta": journal.thoughtDelta(ev.round, ev.text); break;
      case "frame":
        filmstrip.add(ev.frameId, ev.blob, ev.round, ev.reason);
        journal.frameBlob(ev.frameId, ev.blob);
        break;
      case "paused": {
        removePaused?.();
        const current = handle;
        const dismiss = (): void => { removePaused?.(); removePaused = null; };
        removePaused = showPaused(overlayHost, ev, {
          retry: () => { dismiss(); current?.retry(); },
          end: () => { dismiss(); current?.end(); },
        });
        break;
      }
      case "ended": {
        removePaused?.();
        removePaused = null;
        header.setRunning(false);
        meter.finish(ev.record.verdict?.reason ?? `Ended: ${ev.record.endedBy}`);
        const rec = ev.record;
        removeFinished = showFinished(overlayHost, rec, {
          exportPng: () => {
            services.exportPiece(rec.id, rec.settings.exportSize)
              .then(({ blob, filename }) => triggerDownload(blob, filename))
              .catch((e: unknown) => { notice.textContent = `Could not export: ${e instanceof Error ? e.message : String(e)}`; });
          },
          rerun: () => {
            services.rerunSettings(rec.id)
              .then((r) => { if (!disposed) begin(r.prompt, r.settings, r.rerunOf); })
              .catch((e: unknown) => { notice.textContent = `Could not rerun: ${e instanceof Error ? e.message : String(e)}`; });
          },
          newPiece: () => { clearOverlays(); meter.set(null); },
          openInGallery: () => go({ name: "piece", id: rec.id }),
        });
        form?.setEnabled(true);
        handle = null;
        break;
      }
      default: break;
    }
  };

  const begin = (prompt: string, settings: GenerationSettings, rerunOf?: string): void => {
    notice.textContent = "";
    detach?.();
    detach = null;
    resetPanels();
    form?.setEnabled(false);
    meter.set(null);
    let h2: PieceHandle;
    try {
      h2 = services.newDirector().start({ prompt, settings, ...(rerunOf ? { rerunOf } : {}) });
    } catch (e) {
      notice.textContent = `Could not start: ${e instanceof Error ? e.message : String(e)}`;
      form?.setEnabled(true);
      return;
    }
    handle = h2;
    header.setRunning(true);
    const listeners = EVENT_TYPES.map((t) => {
      const fn = (e: Event): void => onEvent((e as CustomEvent<DirectorEvent>).detail);
      h2.events.addEventListener(t, fn);
      return () => h2.events.removeEventListener(t, fn);
    });
    detach = () => { listeners.forEach((off) => off()); };
    h2.done.catch((e: unknown) => {
      if (disposed) return;
      notice.textContent = `The piece failed: ${e instanceof Error ? e.message : String(e)}`;
      header.setRunning(false);
      form?.setEnabled(true);
    });
  };

  const checkHelper = async (): Promise<void> => {
    try {
      const s = await services.backend.health();
      helperReady = s.ok && s.loggedIn;
    } catch {
      helperReady = false;
    }
    if (!disposed) form?.setHelperReady(helperReady);
  };

  void (async () => {
    let loadError = "";
    const defaults = await services.settings.load().catch((e: unknown): GenerationSettings => {
      loadError = `Could not load settings (${e instanceof Error ? e.message : String(e)}); using defaults.`;
      return { ...DEFAULT_SETTINGS, seed: 0 };
    });
    const health = await services.backend.health().catch(() => ({ ok: false, loggedIn: false, models: [] as string[] }));
    if (disposed) return;
    helperReady = health.ok && health.loggedIn;
    form = createPromptForm({ defaults, models: health.models, onSubmit: (p, s) => begin(p, s) });
    form.setHelperReady(helperReady);
    formHost.replaceChildren(form.el);
    if (loadError) notice.textContent = loadError;
    if (opts.rerun) {
      try {
        const r = await services.rerunSettings(opts.rerun);
        if (!disposed) begin(r.prompt, r.settings, r.rerunOf);
      } catch (e) {
        notice.textContent = `Could not rerun: ${e instanceof Error ? e.message : String(e)}`;
      }
    }
  })().catch((e: unknown) => {
    if (!disposed) formHost.replaceChildren(h("p", { class: "studio-notice", role: "alert" }, `Could not start the studio: ${e instanceof Error ? e.message : String(e)}`));
  });
  const poll = setInterval(() => { void checkHelper(); }, HEALTH_POLL_MS);

  return {
    dispose() {
      disposed = true;
      clearInterval(poll);
      detach?.();
      detach = null;
      handle?.stop();
      handle = null;
      clearOverlays();
      journal.dispose();
      filmstrip.dispose();
    },
  };
}
